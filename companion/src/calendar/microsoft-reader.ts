/* A CalendarReader over one signed-in Microsoft account. */

import { MicrosoftAuthError, fetchEvents } from './microsoft-api.ts';
import { cachedProviderReader, type AccountTokens, type DayCache } from './provider-reader.ts';
import type { CalendarReader } from './reader.ts';

export interface MicrosoftReaderOptions {
  /** Account id namespaces cache keys; omitted only by unit fixtures. */
  accountId?: string;
  /** Bare Microsoft calendar ids per slot, for THIS account only. */
  slotCalendarIds: string[][];
  tokens: AccountTokens;
  cache?: DayCache;
  onAuthState?: (error: string | null) => void;
  log?: (message: string) => void;
}

export function microsoftReader(opts: MicrosoftReaderOptions): CalendarReader {
  return cachedProviderReader({
    provider: 'microsoft',
    accountId: opts.accountId,
    slotCalendarIds: opts.slotCalendarIds,
    tokens: opts.tokens,
    cache: opts.cache,
    fetchEvents,
    isAuthError: (err) => err instanceof MicrosoftAuthError,
    onAuthState: opts.onAuthState,
    log: opts.log,
  });
}

export { key } from './provider-reader.ts';
export type { AccountTokens, DayCache } from './provider-reader.ts';
