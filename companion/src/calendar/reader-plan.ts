/* Group a slot mapping into per-provider-account calendar lists. */

import { parseCalendarId } from './ids.ts';
import { accountKey, type Provider } from './providers.ts';

export interface AccountSlotPlan {
  provider: Provider;
  accountId: string;
  slotCalendarIds: string[][];
}

export function planReaders(slotCalendarIds: string[][]): AccountSlotPlan[] {
  const byAccount = new Map<string, AccountSlotPlan>();
  const slotCount = slotCalendarIds.length;
  slotCalendarIds.forEach((ids, slot) => {
    for (const id of ids) {
      const parsed = parseCalendarId(id);
      if (!parsed) continue;
      const key = accountKey(parsed.provider, parsed.accountId);
      let plan = byAccount.get(key);
      if (!plan) {
        plan = {
          provider: parsed.provider,
          accountId: parsed.accountId,
          slotCalendarIds: Array.from({ length: slotCount }, () => []),
        };
        byAccount.set(key, plan);
      }
      plan.slotCalendarIds[slot].push(parsed.calendarId);
    }
  });
  return [...byAccount.values()];
}
