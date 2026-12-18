/* Provider-neutral cached reader: token failure reporting, last-known-day fallback
 * and event spreading shared by Google and Microsoft. */

import { addDays } from '../protocol/codec.ts';
import { ALL_DAY_START_MIN, MAX_EVENTS_PER_DAY } from '../protocol/constants.ts';
import type { CalDate, CalEvent } from '../protocol/types.ts';
import { dayOffset, isoDate, localMidnight, titleOr } from './daymath.ts';
import { calendarIdFor } from './ids.ts';
import type { Provider } from './providers.ts';
import type { CalendarReader } from './reader.ts';

export interface AccountTokens {
  /** Throws the provider's fatal auth error when a human must sign in again. */
  accessToken(): Promise<string>;
}

/** Last known events per (calendar, day). Absence means never fetched. */
export interface DayCache {
  read(keys: string[]): Promise<Record<string, CalEvent[]>>;
  write(entries: Record<string, CalEvent[]>): Promise<void>;
}

export interface ProviderEvent {
  title: string;
  /** Present for a timed event. */
  startIso?: string;
  /** Present for an all-day event: bare YYYY-MM-DD, end EXCLUSIVE. */
  startDate?: string;
  endDate?: string;
}

export interface ProviderReaderOptions {
  provider: Provider;
  /** Account id namespaces cache keys; omitted only by legacy/unit fixtures. */
  accountId?: string;
  /** Bare calendar ids per slot, for THIS account only. */
  slotCalendarIds: string[][];
  tokens: AccountTokens;
  cache?: DayCache;
  fetchEvents: (opts: {
    accessToken: string;
    calendarId: string;
    timeMin: Date;
    timeMax: Date;
  }) => Promise<ProviderEvent[]>;
  isAuthError: (err: unknown) => boolean;
  onAuthState?: (error: string | null) => void;
  log?: (message: string) => void;
}

/** Cache key for one calendar namespace on one day. */
export function key(calendarId: string, date: CalDate): string {
  return `${calendarId}|${isoDate(date)}`;
}

export function cachedProviderReader(opts: ProviderReaderOptions): CalendarReader {
  const log = opts.log ?? (() => {});
  const namespaceFor = (calendarId: string) =>
    opts.accountId ? calendarIdFor(opts.provider, opts.accountId, calendarId) : calendarId;
  const hasLegacyGoogleKey = (calendarId: string) =>
    opts.provider === 'google' && namespaceFor(calendarId) !== calendarId;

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
        if (opts.isAuthError(err)) opts.onAuthState?.(message(err));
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
          const events = await opts.fetchEvents({
            accessToken: token,
            calendarId,
            timeMin,
            timeMax,
          });
          /* Cache every day of the span, including genuinely empty ones. */
          const perDay = spread(events, from, dayCount);
          const ns = namespaceFor(calendarId);
          for (let i = 0; i < dayCount; i++) {
            fresh[key(ns, addDays(from, i))] = perDay[i];
          }
        } catch (err) {
          if (opts.isAuthError(err)) {
            // One token, one verdict: stop asking for the rest of this pass.
            opts.onAuthState?.(message(err));
            token = null;
          }
          log(`${calendarId}: ${message(err)}`);
          stale.push(calendarId);
        }
      }

      if (Object.keys(fresh).length > 0) void opts.cache?.write(fresh);

      let cached: Record<string, CalEvent[]> = {};
      if (stale.length > 0 && opts.cache) {
        const readKeys = new Set<string>();
        for (const calendarId of stale) {
          const ns = namespaceFor(calendarId);
          for (let i = 0; i < dayCount; i++) {
            const date = addDays(from, i);
            readKeys.add(key(ns, date));
            if (hasLegacyGoogleKey(calendarId)) readKeys.add(key(calendarId, date));
          }
        }
        try {
          cached = await opts.cache.read([...readKeys]);
        } catch {
          /* An unreadable cache is an empty one. */
        }
      }

      for (const calendarId of ids) {
        const ns = namespaceFor(calendarId);
        for (let i = 0; i < dayCount; i++) {
          const date = addDays(from, i);
          const primary = key(ns, date);
          const events =
            fresh[primary] ??
            cached[primary] ??
            (hasLegacyGoogleKey(calendarId) ? cached[key(calendarId, date)] : undefined);
          if (events) out[i].push(...events);
        }
      }

      for (let i = 0; i < dayCount; i++) {
        out[i].sort((a, b) => a.startMin - b.startMin || a.title.localeCompare(b.title));
        if (out[i].length > MAX_EVENTS_PER_DAY) out[i] = out[i].slice(0, MAX_EVENTS_PER_DAY);
      }
      return out;
    },
  };
}

function spread(events: ProviderEvent[], from: CalDate, dayCount: number): CalEvent[][] {
  const out: CalEvent[][] = Array.from({ length: dayCount }, () => []);
  for (const ev of events) {
    const title = titleOr(ev.title);

    /* All-day dates are ISO strings with an EXCLUSIVE end, so string compare
     * avoids any timezone conversion that could shift the day. */
    if (ev.startDate) {
      const end = ev.endDate ?? ev.startDate;
      for (let i = 0; i < dayCount; i++) {
        const day = isoDate(addDays(from, i));
        if (ev.startDate <= day && day < end) {
          out[i].push({ startMin: ALL_DAY_START_MIN, allDay: true, title });
        }
      }
      continue;
    }

    if (!ev.startIso) continue;
    const start = new Date(ev.startIso);
    if (Number.isNaN(start.getTime())) continue;
    const index = dayOffset(from, start);
    if (index < 0 || index >= dayCount) continue;
    out[index].push({
      startMin: start.getHours() * 60 + start.getMinutes(),
      allDay: false,
      title,
    });
  }
  return out;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
