/* Every calendar a slot could show, from every signed-in account and provider. */

import type { Account } from '../store/accounts.ts';
import { calendarIdFor } from './ids.ts';
import { providerLabel, type Provider } from './providers.ts';

export interface SlotCalendar {
  /** Namespaced slot id, carrying provider, account and calendar. */
  id: string;
  title: string;
  provider: Provider;
  accountId: string;
  /** Account email, for the picker label `Google · alice@example.com`. */
  source: string;
  color: string;
}

export function catalog(accounts: Account[]): SlotCalendar[] {
  const out: SlotCalendar[] = [];
  for (const account of accounts) {
    for (const c of account.calendars) {
      out.push({
        id: calendarIdFor(account.provider, account.id, c.id),
        title: c.title,
        provider: account.provider,
        accountId: account.id,
        source: account.email,
        color: c.color,
      });
    }
  }
  return out.sort(
    (a, b) =>
      a.source.localeCompare(b.source) ||
      providerLabel(a.provider).localeCompare(providerLabel(b.provider)) ||
      a.title.localeCompare(b.title)
  );
}
