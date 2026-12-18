/* Signing a Google account into THIS APP, in a browser tab.
 *
 * The point of the exercise, and the reason this is now the ONLY door: adding a
 * work account to the PHONE signs it into Gmail, Drive, Photos and everything else
 * the OS syncs, which is a large thing to do to a personal device in order to put
 * six meetings on an e-ink panel. This flow grants one read-only calendar scope to
 * one app, and the account exists nowhere else on the phone.
 *
 * A system browser tab (expo-web-browser's auth session), never a WebView: Google
 * rejects embedded WebViews for OAuth outright, and a Custom Tab is also what lets
 * an existing work session and its SSO be reused instead of retyped.
 *
 * Sits next to the reader it feeds, but it is the half that can only run with a
 * foreground app, a browser and a person looking at it - no sync path may call it.
 * The half that must work at 3am with none of the three is google-tokens.ts, and
 * keeping those two apart is what makes the board able to be answered with the app
 * closed. */

import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';

import {
  AUTH_ENDPOINT,
  SCOPES,
  exchangeCode,
  fetchCalendarList,
  fetchIdentity,
} from './google-api.ts';
import { GOOGLE_REDIRECT_URI } from './google-config.ts';
import { loadGoogleClientId } from '../store/google-client.ts';
import { accessTokenFor, dropAccessToken, holdAccessToken } from './google-tokens.ts';
import { forgetCachedCalendars } from './day-cache.ts';
import { googleCalendarId } from './ids.ts';
import {
  removeAccount,
  saveRefreshToken,
  upsertAccount,
  type GoogleAccount,
} from '../store/accounts.ts';

/* Settles any auth session left open by a redirect that arrived while the app was
 * being brought back from the background. A no-op on a clean native flow; cheap
 * insurance against a promise that never resolves and a button stuck on "Signing
 * in…". Must run at module scope, before any prompt. */
WebBrowser.maybeCompleteAuthSession();

export type SignInResult =
  | { ok: true; account: GoogleAccount }
  | { ok: false; cancelled: boolean; message: string };

export async function signInGoogle(): Promise<SignInResult> {
  const clientId = await loadGoogleClientId();
  if (!clientId) {
    return { ok: false, cancelled: false, message: 'No Google client id set.' };
  }

  const request = new AuthSession.AuthRequest({
    clientId,
    scopes: SCOPES,
    redirectUri: GOOGLE_REDIRECT_URI,
    responseType: AuthSession.ResponseType.Code,
    // PKCE instead of a client secret. An Android OAuth client has no secret, and
    // a secret shipped in an APK would not be one anyway.
    usePKCE: true,
    extraParams: {
      /* Offline access is what the whole device depends on: the board asks for days
       * from a headless task, hours after anyone last held the phone. */
      access_type: 'offline',
      /* Google issues a refresh token on FIRST consent only. Without this, signing
       * the same account in again - after a reinstall, say - succeeds and returns
       * no refresh token, and the account works until its access token expires an
       * hour later. Force the consent screen and it is always issued. */
      prompt: 'consent',
    },
  });

  let result: AuthSession.AuthSessionResult;
  try {
    // Keep the Custom Tab in recents; otherwise Android finishes it on app switch.
    result = await request.promptAsync(
      { authorizationEndpoint: AUTH_ENDPOINT },
      { showInRecents: true, createTask: true }
    );
  } catch (err) {
    return { ok: false, cancelled: false, message: message(err) };
  }

  if (result.type === 'cancel' || result.type === 'dismiss') {
    return { ok: false, cancelled: true, message: 'Sign-in cancelled.' };
  }
  if (result.type !== 'success') {
    const err = result.type === 'error' ? result.error?.message : undefined;
    return { ok: false, cancelled: false, message: err ?? 'Sign-in failed.' };
  }
  const code = result.params.code;
  if (!code || !request.codeVerifier) {
    return { ok: false, cancelled: false, message: 'Google returned no authorization code.' };
  }

  try {
    const tokens = await exchangeCode({
      clientId,
      code,
      codeVerifier: request.codeVerifier,
      redirectUri: GOOGLE_REDIRECT_URI,
    });
    if (!tokens.refreshToken) {
      /* Nothing to store means nothing to refresh, and the account would work for an
       * hour and then quietly stop - exactly the failure this app is worst at
       * showing. Refuse it here instead. */
      return {
        ok: false,
        cancelled: false,
        message: 'Google granted no offline access; try again and approve the consent screen.',
      };
    }

    const identity = await fetchIdentity(tokens.accessToken);
    const calendars = await fetchCalendarList(tokens.accessToken);

    await saveRefreshToken('google', identity.id, tokens.refreshToken);
    dropAccessToken(identity.id);
    holdAccessToken(identity.id, tokens);

    const list = await upsertAccount({
      id: identity.id,
      provider: 'google',
      email: identity.email,
      calendars: calendars.map((c) => ({
        id: c.id,
        title: c.title,
        color: c.color,
        primary: c.primary,
      })),
      calendarsAt: Date.now(),
      authError: null,
    });
    const account = list.find((a) => a.provider === 'google' && a.id === identity.id);
    if (!account) return { ok: false, cancelled: false, message: 'Could not save the account.' };
    return { ok: true, account };
  } catch (err) {
    return { ok: false, cancelled: false, message: message(err) };
  }
}

/** Re-read one account's calendar list - it changes without the app being told. */
export async function refreshAccountCalendars(account: GoogleAccount): Promise<GoogleAccount[]> {
  const token = await accessTokenFor(account.id);
  const calendars = await fetchCalendarList(token);
  return upsertAccount({
    ...account,
    provider: 'google',
    calendars: calendars.map((c) => ({
      id: c.id,
      title: c.title,
      color: c.color,
      primary: c.primary,
    })),
    calendarsAt: Date.now(),
    authError: null,
  });
}

/* Sign an account out of the app. Note what this does NOT do: it does not revoke
 * the grant at Google's end. Deleting the token stops this phone using it, which is
 * what the button says; revoking is at myaccount.google.com and telling the user we
 * had done it when we had not would be worse than not doing it. */
export async function signOutGoogle(account: GoogleAccount): Promise<GoogleAccount[]> {
  dropAccessToken(account.id);
  // Namespaced keys plus legacy bare-id keys from before provider namespacing.
  await forgetCachedCalendars([
    ...account.calendars.map((c) => googleCalendarId(account.id, c.id)),
    ...account.calendars.map((c) => c.id),
  ]);
  return removeAccount('google', account.id);
}

/** Every slot id that belongs to this account - what a sign-out must prune from
 *  the slot mappings, so a slot never points at a calendar nothing can read. */
export function idsForAccount(account: GoogleAccount): string[] {
  return account.calendars.map((c) => googleCalendarId(account.id, c.id));
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
