/* A CalendarReader over one signed-in Google account. */

import { GoogleAuthError, fetchEvents } from './google-api.ts';
import { cachedProviderReader, type AccountTokens, type DayCache } from './provider-reader.ts';
import type { CalendarReader } from './reader.ts';

export interface GoogleReaderOptions {
  /** Account id namespaces cache keys; omitted only by unit fixtures. */
  accountId?: string;
  /** Bare Google calendar ids per slot, for THIS account only. */
  slotCalendarIds: string[][];
  tokens: AccountTokens;
  cache?: DayCache;
  onAuthState?: (error: string | null) => void;
  log?: (message: string) => void;
}

export function googleReader(opts: GoogleReaderOptions): CalendarReader {
  return cachedProviderReader({
    provider: 'google',
    accountId: opts.accountId,
    slotCalendarIds: opts.slotCalendarIds,
    tokens: opts.tokens,
    cache: opts.cache,
    fetchEvents,
    isAuthError: (err) => err instanceof GoogleAuthError,
    onAuthState: opts.onAuthState,
    log: opts.log,
  });
}

export { key } from './provider-reader.ts';
export type { AccountTokens, DayCache } from './provider-reader.ts';
