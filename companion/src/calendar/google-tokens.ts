/* Turning a stored refresh token into a usable access token, with nobody watching.
 *
 * This is the half of Google auth that must work from the headless link task: no
 * React, no browser, no user. google-signin.ts is the other half, the one that
 * needs all three. The split is the whole design - a token that can only be minted
 * while a screen is up would leave the board unable to fetch the day it just asked
 * for, which is the one thing the standing link exists to do.
 *
 * Access tokens are held in memory only. They live an hour, and persisting them
 * would buy one saved round trip per process start at the cost of a second copy of
 * a credential in a second store. The refresh token - the thing actually worth
 * protecting - is in the Keystore, via src/store/accounts.ts. */

import { GoogleAuthError, refreshAccessToken, type TokenResponse } from './google-api.ts';
import { loadGoogleClientId } from '../store/google-client.ts';
import {
  deleteRefreshToken,
  patchAccount,
  readRefreshToken,
  saveRefreshToken,
} from '../store/accounts.ts';
import { accountKey } from './providers.ts';
import type { AccountTokens } from './google-reader.ts';

const PROVIDER = 'google' as const;

/* Refresh a minute early. A token that expires mid-request is a 401 the caller has
 * to distinguish from a revoked account, and that distinction is expensive to get
 * wrong (see google-api.ts) - so avoid needing to make it. */
const EARLY_MS = 60_000;

interface Held {
  token: string;
  expiresAt: number;
}

const held = new Map<string, Held>();
/* One refresh in flight per account. Both slots can read the same account in the
 * same pass, and two simultaneous refreshes are not merely wasteful: Google may
 * rotate the refresh token, and the loser of the race would then store a stale one. */
const inFlight = new Map<string, Promise<string>>();

/** Tokens for one account, in the shape googleReader wants. */
export function accountTokens(accountId: string): AccountTokens {
  return { accessToken: () => accessTokenFor(accountId) };
}

export async function accessTokenFor(accountId: string): Promise<string> {
  const k = accountKey(PROVIDER, accountId);
  const cached = held.get(k);
  if (cached && cached.expiresAt - EARLY_MS > Date.now()) return cached.token;

  const existing = inFlight.get(k);
  if (existing) return existing;

  const run = mint(accountId, k).finally(() => inFlight.delete(k));
  inFlight.set(k, run);
  return run;
}

async function mint(accountId: string, k: string): Promise<string> {
  /* The id that issued the refresh token. A token is bound to its client id, so a
   * user who later edits it makes every existing account fail here - which the
   * catch below reports as "sign in again" rather than hiding. */
  const clientId = await loadGoogleClientId();
  if (!clientId) throw new GoogleAuthError('no Google client id set');

  const refresh = await readRefreshToken(PROVIDER, accountId);
  if (!refresh) throw new GoogleAuthError('signed out');

  let res: TokenResponse;
  try {
    res = await refreshAccessToken({ clientId, refreshToken: refresh });
  } catch (err) {
    if (err instanceof GoogleAuthError) {
      /* Drop the dead token rather than keep retrying it. The account ROW stays, so
       * the Calendars screen can say which account needs signing in again - an
       * account that silently vanished would be the worse failure. */
      await deleteRefreshToken(PROVIDER, accountId);
      await patchAccount(PROVIDER, accountId, { authError: err.message });
    }
    throw err;
  }

  // Google rotates refresh tokens on some accounts; store the new one when it does.
  if (res.refreshToken && res.refreshToken !== refresh) {
    await saveRefreshToken(PROVIDER, accountId, res.refreshToken);
  }
  held.set(k, { token: res.accessToken, expiresAt: res.expiresAt });
  return res.accessToken;
}

/** Seed the in-memory token straight from a sign-in, so the first read after it
 *  does not immediately spend a round trip refreshing a token we already have. */
export function holdAccessToken(accountId: string, res: TokenResponse): void {
  held.set(accountKey(PROVIDER, accountId), {
    token: res.accessToken,
    expiresAt: res.expiresAt,
  });
}

/** Forget an account's cached token - on sign-out, or on a fresh sign-in that
 *  replaces it. */
export function dropAccessToken(accountId: string): void {
  held.delete(accountKey(PROVIDER, accountId));
}
