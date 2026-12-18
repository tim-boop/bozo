/* One reader per slot mapping, over however many signed-in accounts and providers
 * it names. Everything downstream still sees a plain CalendarReader. */

import { dayCache } from './day-cache.ts';
import { googleReader } from './google-reader.ts';
import { microsoftReader } from './microsoft-reader.ts';
import { accountTokens as googleAccountTokens } from './google-tokens.ts';
import { accountTokens as microsoftAccountTokens } from './microsoft-tokens.ts';
import { accountKey } from './providers.ts';
import { planReaders } from './reader-plan.ts';
import { mergeReaders, type CalendarReader } from './reader.ts';
import { patchAccount } from '../store/accounts.ts';

/* Last reported auth state per provider/account, so unchanged verdicts cost nothing. */
const lastAuthState = new Map<string, string | null>();

export function makeReader(
  slotCalendarIds: string[][],
  opts: { log?: (m: string) => void } = {}
): CalendarReader {
  const readers: CalendarReader[] = [];

  for (const plan of planReaders(slotCalendarIds)) {
    const k = accountKey(plan.provider, plan.accountId);
    const onAuthState = (error: string | null) => {
      if (lastAuthState.get(k) === error) return;
      lastAuthState.set(k, error);
      void patchAccount(plan.provider, plan.accountId, { authError: error });
    };
    const log = opts.log
      ? (m: string) => opts.log?.(`[${plan.provider} ${plan.accountId}] ${m}`)
      : undefined;

    if (plan.provider === 'microsoft') {
      readers.push(
        microsoftReader({
          accountId: plan.accountId,
          slotCalendarIds: plan.slotCalendarIds,
          tokens: microsoftAccountTokens(plan.accountId),
          cache: dayCache,
          onAuthState,
          log,
        })
      );
    } else {
      readers.push(
        googleReader({
          accountId: plan.accountId,
          slotCalendarIds: plan.slotCalendarIds,
          tokens: googleAccountTokens(plan.accountId),
          cache: dayCache,
          onAuthState,
          log,
        })
      );
    }
  }

  return mergeReaders(readers);
}
