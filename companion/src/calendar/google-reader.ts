/* A CalendarReader over one signed-in Google account.
 *
 * The seam is the point: from readWindow()'s side this is indistinguishable from
 * the phone's own calendars, so sync.ts, plan.ts, the signature and the firmware
 * all stay exactly as they were. What is different, and what most of this file is
 * about, is that this reader can FAIL - it needs a network and a live token, and it
 * is called from a headless task at 3am as often as from a screen.
 *
 * Hence the cache. A failed read must never look like an empty day: the board would
 * be sent that empty day, store its signature, and then agree with the phone that
 * nothing has changed - a wrong day that stays wrong until something else edits the
 * calendar. Falling back to the last known events is the honest answer, and an
 * unknown day (never fetched) falls back to nothing, which is the only thing it can.
 *
 * Tokens and the cache arrive as interfaces so this file stays runnable under bare
 * `node --test` with a stubbed fetch - the same rule src/protocol/ lives by. */

import { addDays } from '../protocol/codec.ts';
import { ALL_DAY_START_MIN, MAX_EVENTS_PER_DAY } from '../protocol/constants.ts';
import type { CalDate, CalEvent } from '../protocol/types.ts';
import { dayOffset, isoDate, localMidnight, titleOr } from './daymath.ts';
import { GoogleAuthError, fetchEvents, type GoogleEvent } from './google-api.ts';
import type { CalendarReader } from './reader.ts';

export interface AccountTokens {
  /** A usable access token, minting one from the refresh token if needed. Throws
   *  GoogleAuthError when only a human with a browser can fix it. */
  accessToken(): Promise<string>;
}

/** Last known events per (calendar, day). Absence means never fetched, which is a
 *  different thing from a day known to be empty - see the note above. */
export interface DayCache {
  read(keys: string[]): Promise<Record<string, CalEvent[]>>;
  write(entries: Record<string, CalEvent[]>): Promise<void>;
}

export interface GoogleReaderOptions {
  /** Bare Google calendar ids per slot, for THIS account only. */
  slotCalendarIds: string[][];
  tokens: AccountTokens;
  cache?: DayCache;
  /** Told when the account needs a human, and when it stops needing one. Used to
   *  put a re-authorise prompt on the Accounts screen; see app/settings/accounts.tsx. */
  onAuthState?: (error: string | null) => void;
  log?: (message: string) => void;
}

export function googleReader(opts: GoogleReaderOptions): CalendarReader {
  const log = opts.log ?? (() => {});
  return {
    async readRange(slot, from, dayCount) {
      const ids = opts.slotCalendarIds[slot] ?? [];
      const out: CalEvent[][] = Array.from({ length: dayCount }, () => []);
      if (ids.length === 0) return out;

      let token: string | null = null;
      try {
        token = await opts.tokens.accessToken();
        opts.onAuthState?.(null);
      } catch (err) {
        if (err instanceof GoogleAuthError) opts.onAuthState?.(err.message);
        log(`no token: ${message(err)}`);
      }

      const timeMin = localMidnight(from);
      const timeMax = localMidnight(addDays(from, dayCount));
      const fresh: Record<string, CalEvent[]> = {};
      const stale: string[] = [];

      for (const calendarId of ids) {
        if (token === null) {
          stale.push(calendarId);
          continue;
        }
        try {
          const events = await fetchEvents({ accessToken: token, calendarId, timeMin, timeMax });
          /* Write every day in the span, including the empty ones. A day that is
           * genuinely empty has to be cacheable, or an offline read of a free
           * Saturday falls through to "unknown" forever. */
          const perDay = spread(events, from, dayCount);
          for (let i = 0; i < dayCount; i++) fresh[key(calendarId, addDays(from, i))] = perDay[i];
        } catch (err) {
          if (err instanceof GoogleAuthError) {
            // One token, one verdict: if it is dead for this calendar it is dead
            // for the rest, so stop asking rather than burning the window.
            opts.onAuthState?.(err.message);
            token = null;
          }
          log(`${calendarId}: ${message(err)}`);
          stale.push(calendarId);
        }
      }

      if (Object.keys(fresh).length > 0) void opts.cache?.write(fresh);

      /* Anything that failed comes from the cache. Read in one go rather than per
       * calendar: the cache is one AsyncStorage document, so this is one I/O
       * whatever the answer. */
      let cached: Record<string, CalEvent[]> = {};
      if (stale.length > 0 && opts.cache) {
        const keys: string[] = [];
        for (const calendarId of stale) {
          for (let i = 0; i < dayCount; i++) keys.push(key(calendarId, addDays(from, i)));
        }
        try {
          cached = await opts.cache.read(keys);
        } catch {
          /* An unreadable cache is an empty one. */
        }
      }

      for (const calendarId of ids) {
        for (let i = 0; i < dayCount; i++) {
          const k = key(calendarId, addDays(from, i));
          const events = fresh[k] ?? cached[k];
          if (events) out[i].push(...events);
        }
      }

      /* Sorted and capped here as well as in readWindow: the cap decides WHICH
       * events survive, and dropping the tail of a chronological day is defensible
       * where dropping an arbitrary few is not. */
      for (let i = 0; i < dayCount; i++) {
        out[i].sort((a, b) => a.startMin - b.startMin || a.title.localeCompare(b.title));
        if (out[i].length > MAX_EVENTS_PER_DAY) out[i] = out[i].slice(0, MAX_EVENTS_PER_DAY);
      }
      return out;
    },
  };
}

/** The cache key for one calendar on one day. */
export function key(calendarId: string, date: CalDate): string {
  return `${calendarId}|${isoDate(date)}`;
}

/* Google's events, laid out per day of the window.
 *
 * The shape the firmware's day signature expects - see daymath.ts. */
function spread(events: GoogleEvent[], from: CalDate, dayCount: number): CalEvent[][] {
  const out: CalEvent[][] = Array.from({ length: dayCount }, () => []);
  for (const ev of events) {
    const title = titleOr(ev.title);

    /* All-day: a bare date with an EXCLUSIVE end, so a one-day event ends on the
     * next day. Compared as ISO strings, which sort correctly and skip a timezone
     * conversion that could only introduce an off-by-one. */
    if (ev.startDate) {
      const end = ev.endDate ?? ev.startDate;
      for (let i = 0; i < dayCount; i++) {
        const day = isoDate(addDays(from, i));
        if (ev.startDate <= day && day < end) {
          out[i].push({ startMin: ALL_DAY_START_MIN, title });
        }
      }
      continue;
    }

    if (!ev.startIso) continue;
    const start = new Date(ev.startIso);
    if (Number.isNaN(start.getTime())) continue;
    const index = dayOffset(from, start);
    if (index < 0 || index >= dayCount) continue;
    out[index].push({ startMin: start.getHours() * 60 + start.getMinutes(), title });
  }
  return out;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
