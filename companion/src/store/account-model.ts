/* Pure account-row shape, migration and provider-scoped key helpers. */

import type { Provider } from '../calendar/providers.ts';

export interface AccountCalendar {
  id: string;
  title: string;
  color: string;
  primary: boolean;
}

export interface Account {
  /* Google uses the `sub` claim; Microsoft uses the Graph `/me` id. */
  id: string;
  provider: Provider;
  email: string;
  calendars: AccountCalendar[];
  calendarsAt: number;
  authError: string | null;
}

export type GoogleCalendar = AccountCalendar;
export type GoogleAccount = Account;

export const ACCOUNTS_KEY = 'eink-calendar/accounts/v1';

/** Security-store key; Google's existing key must stay unchanged across upgrade. */
export function refreshTokenKey(provider: Provider, accountId: string): string {
  return `${provider}_refresh_${accountId}`;
}

export function accountRowKey(provider: Provider, id: string): string {
  return `${provider}:${id}`;
}

export function normaliseAccount(raw: unknown): Account | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.id !== 'string') return null;
  const calendars = Array.isArray(a.calendars)
    ? a.calendars.filter(
        (c): c is AccountCalendar =>
          !!c && typeof c === 'object' && typeof (c as AccountCalendar).id === 'string'
      )
    : [];
  return {
    id: a.id,
    provider: a.provider === 'microsoft' ? 'microsoft' : 'google',
    email: typeof a.email === 'string' ? a.email : '',
    calendars,
    calendarsAt: typeof a.calendarsAt === 'number' ? a.calendarsAt : 0,
    authError: typeof a.authError === 'string' ? a.authError : null,
  };
}

export function normaliseAccounts(raw: unknown): Account[] {
  if (!Array.isArray(raw)) return [];
  const out: Account[] = [];
  for (const row of raw) {
    const account = normaliseAccount(row);
    if (account) out.push(account);
  }
  return out;
}

export function upsertAccountRow(list: Account[], account: Account): Account[] {
  const exists = list.some((a) => a.provider === account.provider && a.id === account.id);
  return exists
    ? list.map((a) => (a.provider === account.provider && a.id === account.id ? account : a))
    : [...list, account];
}

export function patchAccountRow(
  list: Account[],
  provider: Provider,
  id: string,
  patch: Partial<Account>
): Account[] {
  return list.map((a) =>
    a.provider === provider && a.id === id ? { ...a, ...patch, provider, id } : a
  );
}

export function removeAccountRow(list: Account[], provider: Provider, id: string): Account[] {
  return list.filter((a) => !(a.provider === provider && a.id === id));
}
