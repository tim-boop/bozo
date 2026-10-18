/* Every calendar a slot could show, from every signed-in account, in one list.
 *
 * The pickers do not care which account a calendar came from - a slot merges
 * whatever is ticked - but a person does, which is what `source` is for: two
 * calendars called "Work" are otherwise indistinguishable, and picking the wrong
 * one is invisible until the panel is wrong. */

import type { GoogleAccount } from '../store/accounts.ts';
import { googleCalendarId } from './ids.ts';

export interface SlotCalendar {
  /** The id a slot stores - namespaced by account. See ids.ts. */
  id: string;
  title: string;
  source: string;
  color: string;
}

export function catalog(accounts: GoogleAccount[]): SlotCalendar[] {
  const out: SlotCalendar[] = [];
  for (const account of accounts) {
    for (const c of account.calendars) {
      out.push({
        id: googleCalendarId(account.id, c.id),
        title: c.title,
        source: account.email,
        color: c.color,
      });
    }
  }
  /* Grouped by source, then by name. The list is long on a phone with a few
   * accounts, and a stable grouping is what makes it scannable without headers. */
  return out.sort((a, b) => a.source.localeCompare(b.source) || a.title.localeCompare(b.title));
}
