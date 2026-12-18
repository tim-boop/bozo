/* Where days come from on the phone side.
 *
 * Deliberately an interface rather than a direct Calendar API call, for the same
 * reason the firmware hides Google behind data::CalendarSource: the sync logic
 * should not know or care where the events came from, and it keeps the wire format
 * testable against a fixture. */

import { addDays } from '../protocol/codec.ts';
import { MAX_EVENTS_PER_DAY } from '../protocol/constants.ts';
import { eventListSignature } from '../protocol/signature.ts';
import type { CalDate, CalDay, CalEvent, DayWindow } from '../protocol/types.ts';

export interface CalendarReader {
  /* Events for `dayCount` consecutive days starting at `from`, per day, for ONE
   * device slot. The slot index is passed rather than the calendar ids because the
   * mapping from "slot 1" to "these three calendars" is a user setting, and
   * the sync logic has no business knowing it. */
  readRange(slot: number, from: CalDate, dayCount: number): Promise<CalEvent[][]>;
}

/* Wraps a reader into the DayWindow the protocol wants, applying the caps and
 * computing each day's signature ONCE here - so every later comparison against
 * the device's digest is against a value derived exactly the way the firmware
 * would derive it. */
export async function readWindow(
  reader: CalendarReader,
  slot: number,
  from: CalDate,
  dayCount: number
): Promise<DayWindow> {
  const perDay = await reader.readRange(slot, from, dayCount);
  const days: CalDay[] = [];
  let cursor = from;
  for (let i = 0; i < dayCount; i++) {
    const events = [...(perDay[i] ?? [])]
      .sort((a, b) => a.startMin - b.startMin)
      .slice(0, MAX_EVENTS_PER_DAY);
    days.push({ date: cursor, events, signature: eventListSignature(events) });
    cursor = addDays(cursor, 1);
  }
  return { slot, from, days };
}

/* Combine per-account/provider readers sequentially, then sort and cap each day
 * the same way a single account's reader does. */
export function mergeReaders(readers: CalendarReader[]): CalendarReader {
  if (readers.length === 0) {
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

/** A reader backed by a fixture, for tests and for UI work with no account. */
export function fixtureReader(
  byDate: Record<string, CalEvent[]>,
  perSlot?: Record<number, Record<string, CalEvent[]>>
): CalendarReader {
  return {
    async readRange(slot, from, dayCount) {
      const table = perSlot?.[slot] ?? byDate;
      const out: CalEvent[][] = [];
      let cursor = from;
      for (let i = 0; i < dayCount; i++) {
        out.push(table[`${cursor.year}-${cursor.month}-${cursor.day}`] ?? []);
        cursor = addDays(cursor, 1);
      }
      return out;
    },
  };
}
