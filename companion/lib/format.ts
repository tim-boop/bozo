/* Formatting only. No state, no data access - so a screen never has to decide how a
 * time is spelled, and every screen spells it the same way. */

import type { CalDate } from '~/src/protocol/types';

/** Minutes from local midnight -> "09:00". 24h, because the device is 12h and the
 *  app is the place to be unambiguous. */
export function hhmm(startMin: number): string {
  const h = Math.floor(startMin / 60) % 24;
  const m = startMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];

export function weekdayOf(d: CalDate): string {
  return WEEKDAYS[new Date(d.year, d.month - 1, d.day).getDay()];
}

export function longDate(d: CalDate): string {
  return `${d.day} ${MONTHS[d.month - 1]} ${d.year}`;
}

/* The spine's own format, mirroring model::date_spine_label - "TUESDAY 22 JUL",
 * day-first, named month, no year. Lives here rather than in the glyph because it
 * is a date spelling like every other one in this file; the glyph draws it. */
export function spineLabel(d: CalDate): string {
  const month = MONTHS[d.month - 1].slice(0, 3).toUpperCase();
  return `${weekdayOf(d).toUpperCase()} ${String(d.day).padStart(2, '0')} ${month}`;
}

export function sameDate(a: CalDate, b: CalDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/* "4 min ago". Coarse on purpose: the exact second of the last sync is never the
 * question, "is this fresh" is. */
export function ago(at: number | null, now = Date.now()): string {
  if (at === null) return 'never';
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

/** Unix seconds from the device's STATUS -> the same phrasing. 0 means never. */
export function agoEpoch(epoch: number | undefined | null): string {
  if (!epoch) return 'never';
  return ago(epoch * 1000);
}

/** Index of the event happening now, or -1. Mirrors model::current_index. */
export function currentIndex(startMins: number[], nowMin: number): number {
  let found = -1;
  for (let i = 0; i < startMins.length; i++) {
    if (startMins[i] <= nowMin) found = i;
    else break;
  }
  return found;
}

export function nowMinutes(now = new Date()): number {
  return now.getHours() * 60 + now.getMinutes();
}
