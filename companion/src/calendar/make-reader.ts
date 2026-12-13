/* One reader per slot mapping, over however many signed-in accounts it names.
 *
 * Every sync path builds its reader here - the foreground sync, the preview, the
 * standing link's catch-up and its REQUEST answer - so there is exactly one place
 * that knows a slot can merge more than one Google account. Everything downstream
 * still sees a plain CalendarReader.
 *
 * The account ids come out of the calendar ids themselves (see ids.ts), so no call
 * site has to pass an account list around, and a slot that names an account that
 * has since been signed out simply reads as empty rather than throwing. */

import { MAX_EVENTS_PER_DAY } from '../protocol/constants.ts';
import type { CalEvent } from '../protocol/types.ts';
import { googleDayCache } from './google-cache.ts';
import { googleReader } from './google-reader.ts';
import { accountTokens } from './google-tokens.ts';
import { parseCalendarId } from './ids.ts';
import type { CalendarReader } from './reader.ts';
import { patchAccount } from '../store/accounts.ts';

/* What each account's row was last told, so an unchanged verdict costs nothing.
 * Module-level because a reader is built fresh for every sync pass. */
const lastAuthState = new Map<string, string | null>();

export function makeReader(
  slotCalendarIds: string[][],
  opts: { log?: (m: string) => void } = {}
): CalendarReader {
  const slotCount = slotCalendarIds.length;
  /* accountId -> per-slot bare Google calendar ids. */
  const google = new Map<string, string[][]>();

  slotCalendarIds.forEach((ids, slot) => {
    for (const id of ids) {
      const parsed = parseCalendarId(id);
      if (!parsed) continue;
      let perSlot = google.get(parsed.accountId);
      if (!perSlot) {
        perSlot = Array.from({ length: slotCount }, () => []);
        google.set(parsed.accountId, perSlot);
      }
      perSlot[slot].push(parsed.calendarId);
    }
  });

  const readers: CalendarReader[] = [];
  for (const [accountId, perSlot] of google) {
    readers.push(
      googleReader({
        slotCalendarIds: perSlot,
        tokens: accountTokens(accountId),
        cache: googleDayCache,
        /* Recorded on the account row rather than raised, because the caller is
         * usually a background task with nowhere to raise it TO. The Calendars
         * screen is where a person finds out they have to sign in again.
         *
         * Only on a CHANGE: a healthy account reports "no error" on every read of
         * every slot, and each of those would otherwise be a read-modify-write of
         * the whole accounts document for no new information. */
        onAuthState: (error) => {
          if (lastAuthState.get(accountId) === error) return;
          lastAuthState.set(accountId, error);
          void patchAccount(accountId, { authError: error });
        },
        log: opts.log ? (m) => opts.log?.(`[google ${accountId}] ${m}`) : undefined,
      })
    );
  }

  if (readers.length === 0) {
    /* No signed-in account feeds any slot: an empty day is the truthful answer. */
    return {
      async readRange(_slot, _from, dayCount) {
        return Array.from({ length: dayCount }, () => []);
      },
    };
  }
  if (readers.length === 1) return readers[0];

  return {
    async readRange(slot, from, dayCount) {
      const out: CalEvent[][] = Array.from({ length: dayCount }, () => []);
      /* Sequential, not Promise.all: the sources contend for the same radio and the
       * same JS thread, and a REQUEST answer is already inside the board's awake
       * window. Overlapping them buys little and makes a slow account able to stall
       * a fast one's cache write. */
      for (const reader of readers) {
        const part = await reader.readRange(slot, from, dayCount);
        for (let i = 0; i < dayCount; i++) out[i].push(...(part[i] ?? []));
      }
      for (let i = 0; i < dayCount; i++) {
        out[i].sort((a, b) => a.startMin - b.startMin || a.title.localeCompare(b.title));
        if (out[i].length > MAX_EVENTS_PER_DAY) out[i] = out[i].slice(0, MAX_EVENTS_PER_DAY);
      }
      return out;
    },
  };
}
