/* Google accounts signed in through the browser, and their refresh tokens.
 *
 * Separate from settings.ts deliberately. A settings document is read and rewritten
 * wholesale on every edit, and these rows are credentials: a refresh token must not
 * ride along in a JSON blob that a slot rename overwrites. So the ACCOUNT (who it
 * is and which calendars it offers) lives in AsyncStorage next to
 * the rest of the app's state, and the token that can actually read a calendar
 * lives in the Keystore-backed store, one key per account.
 *
 * This is the only file that may name expo-secure-store. It must stay usable from
 * the headless link task, which has no React tree and no UI to sign anyone in with -
 * so nothing here may prompt, and every path has to work with the app closed. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

/** One calendar the account offers, as the picker needs it. */
export interface GoogleCalendar {
  id: string;
  title: string;
  color: string;
  primary: boolean;
}

export interface GoogleAccount {
  /** The `sub` claim: stable across an email change, which the address is not. */
  id: string;
  /* The address, and the only name this account has. There used to be a
   * user-settable label as well; it was removed because it was a second name for a
   * thing that already has an unambiguous one, and the picker needs the address
   * anyway - "which Work calendar is this" is answered by the account it came from,
   * not by what someone typed about it a month ago. */
  email: string;
  calendars: GoogleCalendar[];
  /** When the calendar list was last fetched, for a "refresh" that can say so. */
  calendarsAt: number;
  /* The last refusal from Google, or null. Held rather than thrown away because a
   * revoked token is otherwise indistinguishable from an empty calendar: the days
   * simply stop changing, on a device whose whole point is that you do not look at
   * it. The Calendars screen reads this. */
  authError: string | null;
}

const KEY = 'eink-calendar/accounts/v1';
const TOKEN_PREFIX = 'google_refresh_';

export async function loadAccounts(): Promise<GoogleAccount[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isAccount).map(normalise);
  } catch {
    // Same reasoning as settings.ts: a corrupt document is worth less than a
    // working app. The tokens survive it - they are in a different store.
    return [];
  }
}

async function saveAccounts(list: GoogleAccount[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* Losing a row must never break a sync. */
  }
}

/** Add or replace one account. */
export async function upsertAccount(account: GoogleAccount): Promise<GoogleAccount[]> {
  const list = await loadAccounts();
  const next = list.some((a) => a.id === account.id)
    ? list.map((a) => (a.id === account.id ? account : a))
    : [...list, account];
  await saveAccounts(next);
  return next;
}

/** Patch one account's stored fields. Returns the new list so a caller can setState. */
export async function patchAccount(
  id: string,
  patch: Partial<GoogleAccount>,
): Promise<GoogleAccount[]> {
  const list = await loadAccounts();
  const next = list.map((a) => (a.id === id ? { ...a, ...patch } : a));
  await saveAccounts(next);
  return next;
}

/* Forget an account entirely. The token goes first: an account row with no token
 * is a visible, fixable state ("sign in again"), where a token with no row is an
 * invisible one - a credential nothing in the app can reach or revoke. */
export async function removeAccount(id: string): Promise<GoogleAccount[]> {
  await deleteRefreshToken(id);
  const next = (await loadAccounts()).filter((a) => a.id !== id);
  await saveAccounts(next);
  return next;
}

export async function saveRefreshToken(accountId: string, token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_PREFIX + accountId, token);
}

export async function readRefreshToken(accountId: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_PREFIX + accountId);
  } catch {
    // A Keystore that will not open (device just booted, still locked) is a
    // temporary no, not a revoked account. The caller retries on the next pass.
    return null;
  }
}

export async function deleteRefreshToken(accountId: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(TOKEN_PREFIX + accountId);
  } catch {
    /* Nothing useful to do; the row is going away regardless. */
  }
}

const isAccount = (x: unknown): x is GoogleAccount =>
  !!x && typeof x === 'object' && typeof (x as GoogleAccount).id === 'string';

function normalise(a: GoogleAccount): GoogleAccount {
  return {
    id: a.id,
    email: typeof a.email === 'string' ? a.email : '',
    calendars: Array.isArray(a.calendars) ? a.calendars : [],
    calendarsAt: typeof a.calendarsAt === 'number' ? a.calendarsAt : 0,
    authError: typeof a.authError === 'string' ? a.authError : null,
  };
}
