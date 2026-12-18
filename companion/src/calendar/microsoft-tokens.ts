/* Turning a stored Microsoft refresh token into an access token with no UI. */

import { MicrosoftAuthError, refreshAccessToken, type TokenResponse } from './microsoft-api.ts';
import { loadMicrosoftClientId } from '../store/microsoft-client.ts';
import {
  deleteRefreshToken,
  patchAccount,
  readRefreshToken,
  saveRefreshToken,
} from '../store/accounts.ts';
import { accountKey } from './providers.ts';
import type { AccountTokens } from './provider-reader.ts';

const EARLY_MS = 60_000;
const PROVIDER = 'microsoft' as const;

interface Held {
  token: string;
  expiresAt: number;
}

const held = new Map<string, Held>();
/* One refresh in flight per account; Microsoft rotates refresh tokens, so two
 * racing refreshes could store a stale one. */
const inFlight = new Map<string, Promise<string>>();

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
  const clientId = await loadMicrosoftClientId();
  if (!clientId) throw new MicrosoftAuthError('no Microsoft client id set');

  const refresh = await readRefreshToken(PROVIDER, accountId);
  if (!refresh) throw new MicrosoftAuthError('signed out');

  let res: TokenResponse;
  try {
    res = await refreshAccessToken({ clientId, refreshToken: refresh });
  } catch (err) {
    if (err instanceof MicrosoftAuthError) {
      /* Keep the row so the Calendars screen can show which account needs sign-in. */
      await deleteRefreshToken(PROVIDER, accountId);
      await patchAccount(PROVIDER, accountId, { authError: err.message });
    }
    throw err;
  }

  if (res.refreshToken && res.refreshToken !== refresh) {
    await saveRefreshToken(PROVIDER, accountId, res.refreshToken);
  }
  held.set(k, { token: res.accessToken, expiresAt: res.expiresAt });
  return res.accessToken;
}

export function holdAccessToken(accountId: string, res: TokenResponse): void {
  held.set(accountKey(PROVIDER, accountId), {
    token: res.accessToken,
    expiresAt: res.expiresAt,
  });
}

export function dropAccessToken(accountId: string): void {
  held.delete(accountKey(PROVIDER, accountId));
}
