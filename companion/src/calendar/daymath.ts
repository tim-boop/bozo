/* The day arithmetic both readers must agree on.
 *
 * Shared rather than duplicated because the two implementations feed the SAME
 * per-day signature (signature.ts), and the board compares that signature against
 * the one it already holds. Two readers that disagree by one day about where a
 * DST-crossing week starts produce a day that is permanently "changed" - a sync
 * that never settles, on a device whose battery budget assumes it does. */

import type { CalDate } from '../protocol/types.ts';

/** A calendar DATE at local midnight, built field-by-field so the phone's own
 *  timezone applies - `startMin` is minutes from LOCAL midnight. */
export function localMidnight(d: CalDate): Date {
  return new Date(d.year, d.month - 1, d.day, 0, 0, 0, 0);
}

/* Whole local days between a window's first day and an instant. From calendar
 * fields, not a millisecond division: a DST transition inside the window makes
 * some of those days 23 or 25 hours long and the division lands on the wrong day. */
export function dayOffset(from: CalDate, when: Date): number {
  const a = Date.UTC(from.year, from.month - 1, from.day);
  const b = Date.UTC(when.getFullYear(), when.getMonth(), when.getDate());
  return Math.round((b - a) / 86400000);
}

/** An untitled event is still information: something is booked. Say so rather than
 *  painting a blank row the reader will read as a rendering bug. */
export function titleOr(title: string | null | undefined): string {
  const t = (title ?? '').trim();
  return t.length > 0 ? t : '(no title)';
}

/** `YYYY-MM-DD`, the form Google uses for an all-day boundary. Comparable as a
 *  string, which is why the all-day span test needs no Date at all. */
export function isoDate(d: CalDate): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}
