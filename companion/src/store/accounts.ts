/* Signed-in Google and Microsoft accounts, and their refresh tokens.
 *
 * Account rows live in AsyncStorage; refresh tokens stay in the Keystore-backed
 * store under provider-scoped keys. Only this file may name expo-secure-store. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import {
  ACCOUNTS_KEY,
  normaliseAccounts,
  patchAccountRow,
  refreshTokenKey,
  removeAccountRow,
  upsertAccountRow,
  type Account,
  type AccountCalendar,
  type GoogleAccount,
  type GoogleCalendar,
} from './account-model.ts';
import type { Provider } from '../calendar/providers.ts';

export type { Account, AccountCalendar, GoogleAccount, GoogleCalendar };
export type { Provider };

export {
  accountRowKey,
  normaliseAccount,
  normaliseAccounts,
  refreshTokenKey,
} from './account-model.ts';

export async function loadAccounts(): Promise<Account[]> {
  try {
    const raw = await AsyncStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    return normaliseAccounts(JSON.parse(raw));
  } catch {
    return [];
  }
}

async function saveAccounts(list: Account[]): Promise<void> {
  try {
    await AsyncStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
  } catch {
    /* Losing a row must never break a sync. */
  }
}

export async function upsertAccount(account: Account): Promise<Account[]> {
  const next = upsertAccountRow(await loadAccounts(), account);
  await saveAccounts(next);
  return next;
}

export async function patchAccount(
  provider: Provider,
  id: string,
  patch: Partial<Account>
): Promise<Account[]> {
  const next = patchAccountRow(await loadAccounts(), provider, id, patch);
  await saveAccounts(next);
  return next;
}

/* Token first: a row without a token is visibly fixable, a token without a row is not. */
export async function removeAccount(provider: Provider, id: string): Promise<Account[]> {
  await deleteRefreshToken(provider, id);
  const next = removeAccountRow(await loadAccounts(), provider, id);
  await saveAccounts(next);
  return next;
}

export async function saveRefreshToken(
  provider: Provider,
  accountId: string,
  token: string
): Promise<void> {
  await SecureStore.setItemAsync(refreshTokenKey(provider, accountId), token);
}

export async function readRefreshToken(
  provider: Provider,
  accountId: string
): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(refreshTokenKey(provider, accountId));
  } catch {
    // An unreadable Keystore is temporary, not a revoked account.
    return null;
  }
}

export async function deleteRefreshToken(provider: Provider, accountId: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(refreshTokenKey(provider, accountId));
  } catch {
    /* Nothing useful to do when the row is going away. */
  }
}
