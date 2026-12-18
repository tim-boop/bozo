/* Signing a Microsoft account into THIS APP, in a browser tab. */

import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';

import {
  AUTH_ENDPOINT,
  SCOPES,
  exchangeCode,
  fetchCalendarList,
  fetchIdentity,
} from './microsoft-api.ts';
import { MICROSOFT_REDIRECT_URI } from './microsoft-config.ts';
import { loadMicrosoftClientId } from '../store/microsoft-client.ts';
import { accessTokenFor, dropAccessToken, holdAccessToken } from './microsoft-tokens.ts';
import { forgetCachedCalendars } from './day-cache.ts';
import { microsoftCalendarId } from './ids.ts';
import { removeAccount, saveRefreshToken, upsertAccount, type Account } from '../store/accounts.ts';

WebBrowser.maybeCompleteAuthSession();

export type SignInResult =
  | { ok: true; account: Account }
  | { ok: false; cancelled: boolean; message: string };

export async function signInMicrosoft(): Promise<SignInResult> {
  const clientId = await loadMicrosoftClientId();
  if (!clientId) {
    return { ok: false, cancelled: false, message: 'No Microsoft client id set.' };
  }

  const request = new AuthSession.AuthRequest({
    clientId,
    scopes: SCOPES,
    redirectUri: MICROSOFT_REDIRECT_URI,
    responseType: AuthSession.ResponseType.Code,
    usePKCE: true,
    extraParams: { response_mode: 'query', prompt: 'select_account' },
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
    return { ok: false, cancelled: false, message: 'Microsoft returned no authorization code.' };
  }

  try {
    const tokens = await exchangeCode({
      clientId,
      code,
      codeVerifier: request.codeVerifier,
      redirectUri: MICROSOFT_REDIRECT_URI,
    });
    if (!tokens.refreshToken) {
      return {
        ok: false,
        cancelled: false,
        message: 'Microsoft granted no offline access; try again and approve the consent screen.',
      };
    }

    const identity = await fetchIdentity(tokens.accessToken);
    const calendars = await fetchCalendarList(tokens.accessToken);

    await saveRefreshToken('microsoft', identity.id, tokens.refreshToken);
    dropAccessToken(identity.id);
    holdAccessToken(identity.id, tokens);

    const list = await upsertAccount({
      id: identity.id,
      provider: 'microsoft',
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
    const account = list.find((a) => a.provider === 'microsoft' && a.id === identity.id);
    if (!account) {
      return { ok: false, cancelled: false, message: 'Could not save the account.' };
    }
    return { ok: true, account };
  } catch (err) {
    return { ok: false, cancelled: false, message: message(err) };
  }
}

/** Re-read one Microsoft account's calendar list. */
export async function refreshAccountCalendars(account: Account): Promise<Account[]> {
  const token = await accessTokenFor(account.id);
  const calendars = await fetchCalendarList(token);
  return upsertAccount({
    ...account,
    provider: 'microsoft',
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

/* Local sign-out only; revoking at Microsoft's end is left to the account page. */
export async function signOutMicrosoft(account: Account): Promise<Account[]> {
  dropAccessToken(account.id);
  await forgetCachedCalendars(idsForAccount(account));
  return removeAccount('microsoft', account.id);
}

export function idsForAccount(account: Account): string[] {
  return account.calendars.map((c) => microsoftCalendarId(account.id, c.id));
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
