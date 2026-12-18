/* The only file that names Microsoft Entra and Graph endpoints. */

import type { ProviderEvent } from './provider-reader.ts';

const AUTH_HOST = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const TOKEN_HOST = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH_API = 'https://graph.microsoft.com/v1.0';

export const SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'User.Read',
  'Calendars.Read',
];
const SCOPE_STRING = SCOPES.join(' ');

export const AUTH_ENDPOINT = AUTH_HOST;
export const TOKEN_ENDPOINT = TOKEN_HOST;

export class MicrosoftAuthError extends Error {
  readonly fatal = true;
}

export class MicrosoftApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface TokenResponse {
  accessToken: string;
  /** Unix ms. Treated as advisory and refreshed early. */
  expiresAt: number;
  refreshToken: string | null;
}

/** Swap an authorization code for tokens. PKCE, no client secret. */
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
    scope: SCOPE_STRING,
  });
}

/** Mint a new access token from the headless-safe refresh leg. */
export async function refreshAccessToken(opts: {
  clientId: string;
  refreshToken: string;
}): Promise<TokenResponse> {
  const t = await tokenRequest({
    client_id: opts.clientId,
    refresh_token: opts.refreshToken,
    grant_type: 'refresh_token',
    scope: SCOPE_STRING,
  });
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
    /* Fatal codes mean a human must sign in again; server/throttle codes are
     * weather and fall back to the cache. */
    if (code === 'temporarily_unavailable' || code === 'server_error' || res.status >= 500) {
      throw new MicrosoftApiError(res.status, code);
    }
    if (
      res.status === 400 ||
      res.status === 401 ||
      res.status === 403 ||
      code === 'invalid_grant' ||
      code === 'invalid_client' ||
      code === 'interaction_required' ||
      code === 'consent_required' ||
      code === 'unauthorized_client'
    ) {
      throw new MicrosoftAuthError(code);
    }
    throw new MicrosoftApiError(res.status, code);
  }
  const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : 3600;
  return {
    accessToken: String(json.access_token ?? ''),
    expiresAt: nowMs() + expiresIn * 1000,
    refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : null,
  };
}

export interface MicrosoftIdentity {
  id: string;
  email: string;
}

export async function fetchIdentity(accessToken: string): Promise<MicrosoftIdentity> {
  const json = await getJson<{
    id?: string;
    mail?: string | null;
    userPrincipalName?: string | null;
  }>(`${GRAPH_API}/me`, accessToken);
  if (!json.id) throw new MicrosoftAuthError('userinfo returned no subject');
  const email =
    (typeof json.mail === 'string' && json.mail) ||
    (typeof json.userPrincipalName === 'string' && json.userPrincipalName) ||
    '';
  return { id: json.id, email };
}

export interface MicrosoftCalendarEntry {
  id: string;
  title: string;
  color: string;
  primary: boolean;
}

interface Paged {
  value?: Array<Record<string, unknown>>;
  '@odata.nextLink'?: string;
}

/** Every calendar this account can read, for the slot pickers. */
export async function fetchCalendarList(accessToken: string): Promise<MicrosoftCalendarEntry[]> {
  const out: MicrosoftCalendarEntry[] = [];
  let next: string | undefined = `${GRAPH_API}/me/calendars?$top=100`;
  while (next) {
    const page: Paged = await getJson<Paged>(next, accessToken);
    for (const item of page.value ?? []) {
      const id = typeof item.id === 'string' ? item.id : '';
      if (!id) continue;
      out.push({
        id,
        title: String(item.name ?? id),
        color: typeof item.hexColor === 'string' && item.hexColor ? item.hexColor : '#888888',
        primary: item.isDefaultCalendar === true,
      });
    }
    next = typeof page['@odata.nextLink'] === 'string' ? page['@odata.nextLink'] : undefined;
  }
  return out;
}

/** Flattened event shape; all-day dates are bare YYYY-MM-DD with EXCLUSIVE end. */
export type MicrosoftEvent = ProviderEvent;

/** Events for one calendar over one instant range, following @odata.nextLink. */
export async function fetchEvents(opts: {
  accessToken: string;
  calendarId: string;
  timeMin: Date;
  timeMax: Date;
}): Promise<MicrosoftEvent[]> {
  const out: MicrosoftEvent[] = [];
  let url: string | undefined = buildEventsUrl(opts);
  while (url) {
    const page: Paged = await getJson<Paged>(url, opts.accessToken, {
      Prefer: 'outlook.timezone="UTC"',
    });
    for (const item of page.value ?? []) {
      if (item.isCancelled === true) continue;
      const title = typeof item.subject === 'string' ? item.subject : '';
      const start = item.start as { dateTime?: unknown } | undefined;
      const end = item.end as { dateTime?: unknown } | undefined;
      if (item.isAllDay === true) {
        const startDate = datePart(start?.dateTime);
        if (!startDate) continue;
        out.push({
          title,
          startDate,
          endDate: datePart(end?.dateTime) ?? startDate,
        });
      } else {
        const startAt = parseGraphDateTime(start);
        if (!startAt) continue;
        out.push({ title, startIso: startAt.toISOString() });
      }
    }
    const nextLink = page['@odata.nextLink'];
    url = typeof nextLink === 'string' ? nextLink : undefined;
  }
  return out;
}

function buildEventsUrl(opts: { calendarId: string; timeMin: Date; timeMax: Date }): string {
  const url = new URL(
    `${GRAPH_API}/me/calendars/${encodeURIComponent(opts.calendarId)}/calendarView`
  );
  url.searchParams.set('startDateTime', opts.timeMin.toISOString());
  url.searchParams.set('endDateTime', opts.timeMax.toISOString());
  url.searchParams.set('$top', '250');
  url.searchParams.set('$select', 'subject,isCancelled,isAllDay,start,end');
  return url.toString();
}

/* Graph dateTime values omit the offset and are in the requested response zone
 * (we always ask for UTC). Normalise to a real instant, trimming 7-digit fractions. */
function parseGraphDateTime(value: unknown): Date | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = (value as { dateTime?: unknown }).dateTime;
  if (typeof raw !== 'string') return undefined;
  const match =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?)(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/.exec(raw);
  if (!match) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  const [, base, fraction = '', zone] = match;
  const ms = (fraction + '000').slice(0, 3);
  let suffix = zone ?? 'Z';
  if (suffix !== 'Z' && !suffix.includes(':')) suffix = `${suffix.slice(0, 3)}:${suffix.slice(3)}`;
  const d = new Date(`${base}.${ms}${suffix}`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function datePart(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match ? match[1] : undefined;
}

async function getJson<T>(
  url: string,
  accessToken: string,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, ...extraHeaders },
  });
  if (res.status === 401) throw new MicrosoftAuthError('token rejected');
  if (!res.ok) throw new MicrosoftApiError(res.status, `http ${res.status}`);
  return (await res.json()) as T;
}

function nowMs(): number {
  return Date.now();
}
