/* Screenshot-only calendar reader: the real makeReader reaches Google, so every
 * preview in the harness comes from fixtures.ts instead. */

import { addDays } from '../../../src/protocol/codec.ts';
import type { CalendarReader } from '../../../src/calendar/reader.ts';
import { EVENTS_BY_SLOT } from '../fixtures.ts';

export function makeReader(
  _slotCalendarIds: string[][],
  _opts: { log?: (message: string) => void } = {}
): CalendarReader {
  return {
    async readRange(slot, from, dayCount) {
      const table = EVENTS_BY_SLOT[slot] ?? {};
      const out = [];
      let cursor = from;
      for (let i = 0; i < dayCount; i++) {
        out.push(table[`${cursor.year}-${cursor.month}-${cursor.day}`] ?? []);
        cursor = addDays(cursor, 1);
      }
      return out;
    },
  };
}
