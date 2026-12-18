/* The only file that names Google's Calendar REST API.
 *
 * A seam like reader.ts, for the same reason: everything above it deals in
 * `{ startMin, allDay, title }` and knows nothing about OAuth, page tokens or RFC3339. It is
 * also deliberately dependency-free - `fetch` and nothing else - so it runs under
 * bare `node --test` with a stubbed fetch, like src/protocol/ does. The phone is a
 * slow way to find out that a page token was handled wrong.
 *
 * Why the app talks to Google directly: a work account that is not signed in to the
 * OS has no Calendar Provider rows to read. This path exists so the account can be
 * signed in to THIS APP, in a browser tab, and nowhere else. */

const AUTH_HOST = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_HOST = 'https://oauth2.googleapis.com/token';
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const CAL_API = 'https://www.googleapis.com/calendar/v3';

/* Read-only, and the narrowest scope that still lists the account's calendars.
 * `calendar.readonly` covers both the list and the events; asking for anything
 * writable would be asking a work account's admin to approve a thing the device
 * physically cannot do - it has two buttons and no keyboard. */
export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly'];

export const AUTH_ENDPOINT = AUTH_HOST;
export const TOKEN_ENDPOINT = TOKEN_HOST;

/* Two failure kinds, because they need opposite responses. `AuthError` means this
 * account will never work again without a human in a browser (revoked, or the
 * consent expired) and must be SHOWN. Anything else is weather - offline, a 500, a
 * rate limit - and must fall back to the cache silently. Conflating them is how a
 * revoked work account turns into a display that quietly stops updating. */
export class GoogleAuthError extends Error {
  readonly fatal = true;
}

export class GoogleApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface TokenResponse {
  accessToken: string;
  /** Unix ms. Google says 3600s; we treat it as advisory and refresh early. */
  expiresAt: number;
  refreshToken: string | null;
}

/** Swap an authorization code for tokens. PKCE, no client secret - see AGENTS.md. */
export async function exchangeCode(opts: {
  clientId: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<TokenResponse> {
  return tokenRequest({
    client_id: opts.clientId,
    code: opts.code,
    code_verifier: opts.codeVerifier,
    redirect_uri: opts.redirectUri,
    grant_type: 'authorization_code',
  });
}

/** Mint a new access token. The only network call the headless task can make on
 *  its own behalf - everything else here needs the result of this one. */
export async function refreshAccessToken(opts: {
  clientId: string;
  refreshToken: string;
}): Promise<TokenResponse> {
  const t = await tokenRequest({
    client_id: opts.clientId,
    refresh_token: opts.refreshToken,
    grant_type: 'refresh_token',
  });
  // A refresh response carries no refresh_token of its own; keep the one we used.
  return { ...t, refreshToken: t.refreshToken ?? opts.refreshToken };
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_HOST, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* Left empty; the status below is what matters. */
  }
  if (!res.ok) {
    const code = typeof json.error === 'string' ? json.error : `http ${res.status}`;
    /* `invalid_grant` is the one that means "a human must sign in again": the user
     * revoked us, changed their password, or - if the OAuth consent screen is still
     * in Testing - the seven-day refresh-token expiry fired. See docs/GOOGLE_ACCOUNTS.md. */
    if (code === 'invalid_grant' || code === 'invalid_client' || res.status === 400) {
      throw new GoogleAuthError(code);
    }
    throw new GoogleApiError(res.status, code);
  }
  const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  return {
    accessToken: String(json.access_token ?? ''),
    expiresAt: nowMs() + expiresIn * 1000,
    refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : null,
  };
}

export interface GoogleIdentity {
  id: string;
  email: string;
}

/* Who just signed in. From the userinfo endpoint rather than by decoding the
 * id_token: decoding means base64url in an environment where `atob`'s presence
 * depends on the JS engine, to learn two fields we can simply ask for. */
export async function fetchIdentity(accessToken: string): Promise<GoogleIdentity> {
  const json = await getJson<{ sub?: string; email?: string }>(USERINFO, accessToken);
  if (!json.sub) throw new GoogleAuthError('userinfo returned no subject');
  return { id: json.sub, email: json.email ?? '' };
}

export interface GoogleCalendarEntry {
  id: string;
  title: string;
  color: string;
  primary: boolean;
}

/** Every calendar this account can read, for the slot pickers. */
export async function fetchCalendarList(accessToken: string): Promise<GoogleCalendarEntry[]> {
  const out: GoogleCalendarEntry[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`${CAL_API}/users/me/calendarList`);
    url.searchParams.set('minAccessRole', 'reader');
    url.searchParams.set('maxResults', '250');
    url.searchParams.set('showHidden', 'false');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const page = await getJson<{
      items?: Array<Record<string, unknown>>;
      nextPageToken?: string;
    }>(url.toString(), accessToken);
    for (const item of page.items ?? []) {
      const id = typeof item.id === 'string' ? item.id : '';
      if (!id) continue;
      out.push({
        id,
        title: String(item.summaryOverride ?? item.summary ?? id),
        color: typeof item.backgroundColor === 'string' ? item.backgroundColor : '#888888',
        primary: item.primary === true,
      });
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return out;
}

/** What one event looks like once Google's several start/end shapes are flattened. */
export interface GoogleEvent {
  title: string;
  /** Present for a timed event. */
  startIso?: string;
  /** Present for an all-day event: a bare YYYY-MM-DD, end EXCLUSIVE. */
  startDate?: string;
  endDate?: string;
}

/* Events for one calendar over one instant range.
 *
 * `singleEvents=true` is what makes recurrence someone else's problem - Google
 * expands the series server-side, so the reader sees a flat list of instances
 * rather than a rule it would have to interpret. */
export async function fetchEvents(opts: {
  accessToken: string;
  calendarId: string;
  timeMin: Date;
  timeMax: Date;
}): Promise<GoogleEvent[]> {
  const out: GoogleEvent[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`${CAL_API}/calendars/${encodeURIComponent(opts.calendarId)}/events`);
    url.searchParams.set('timeMin', opts.timeMin.toISOString());
    url.searchParams.set('timeMax', opts.timeMax.toISOString());
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('orderBy', 'startTime');
    url.searchParams.set('maxResults', '250');
    url.searchParams.set('fields', 'items(summary,status,start,end),nextPageToken');
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const page = await getJson<{
      items?: Array<Record<string, any>>;
      nextPageToken?: string;
    }>(url.toString(), opts.accessToken);
    for (const item of page.items ?? []) {
      // A cancelled instance of a recurring event still comes back; it is a hole in
      // the series, not a thing on the day.
      if (item.status === 'cancelled') continue;
      const title = typeof item.summary === 'string' ? item.summary : '';
      if (typeof item.start?.dateTime === 'string') {
        out.push({ title, startIso: item.start.dateTime });
      } else if (typeof item.start?.date === 'string') {
        out.push({
          title,
          startDate: item.start.date,
          endDate: typeof item.end?.date === 'string' ? item.end.date : item.start.date,
        });
      }
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return out;
}

async function getJson<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 401) throw new GoogleAuthError('token rejected');
  if (!res.ok) {
    /* 403 is ambiguous and both readings are common: a Workspace admin blocking the
     * app (fatal) and a rate limit (weather). Treated as weather, because the cost
     * of being wrong that way is a stale day, and the cost of the other way is
     * telling a user to re-authorise an account that was working fine. */
    throw new GoogleApiError(res.status, `http ${res.status}`);
  }
  return (await res.json()) as T;
}

/* Wrapped so a test can hold the clock still without stubbing global Date. */
function nowMs(): number {
  return Date.now();
}
