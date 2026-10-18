/* The last events we saw for a Google day, so a read with no network is still an
 * answer.
 *
 * Why this is not optional: a Google calendar is a request that can fail. The board
 * asks for days
 * through the headless link at whatever hour it wakes, and a failed read that
 * returned "no events" would be *believed* - encoded, signed, sent, and stored as
 * current (plan.ts compares signatures, not freshness). One dropped request would
 * blank a day until something else edited it.
 *
 * One AsyncStorage document rather than a key per day: a read is one I/O, a write is
 * one I/O, and the whole thing is a few tens of KB at the retention below. */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { CalEvent } from '../protocol/types.ts';
import type { DayCache } from './google-reader.ts';

const KEY = 'eink-calendar/google-days/v1';

/* How far either side of today to keep. The board's window is 7 days, but paging
 * (a REQUEST) can land anywhere, and a day that was worth fetching once is worth
 * a hundred bytes. Far enough to be useful, near enough to stay small. */
const KEEP_DAYS = 35;

type Doc = Record<string, CalEvent[]>;

/* Writes are serialised through one promise chain. The reader fires them without
 * awaiting (a cache write must not slow a sync down), and two accounts finishing at
 * once would otherwise both read-modify-write the same document and one would win. */
let tail: Promise<unknown> = Promise.resolve();

export const googleDayCache: DayCache = {
  async read(keys) {
    const doc = await loadDoc();
    const out: Doc = {};
    for (const k of keys) {
      const hit = doc[k];
      if (hit) out[k] = hit;
    }
    return out;
  },

  write(entries) {
    tail = tail.then(async () => {
      const doc = await loadDoc();
      Object.assign(doc, entries);
      try {
        await AsyncStorage.setItem(KEY, JSON.stringify(prune(doc)));
      } catch {
        /* A cache that will not write is a cache miss later, not a failure now. */
      }
    });
    return tail as Promise<void>;
  },
};

/** Drop everything for one calendar - what signing an account out has to do, since
 *  its days are no longer anybody's to hold. */
export async function forgetCachedCalendars(calendarIds: string[]): Promise<void> {
  if (calendarIds.length === 0) return;
  tail = tail.then(async () => {
    const doc = await loadDoc();
    for (const k of Object.keys(doc)) {
      const bar = k.lastIndexOf('|');
      if (bar > 0 && calendarIds.includes(k.slice(0, bar))) delete doc[k];
    }
    try {
      await AsyncStorage.setItem(KEY, JSON.stringify(doc));
    } catch {
      /* As above. */
    }
  });
  await tail;
}

async function loadDoc(): Promise<Doc> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Doc) : {};
  } catch {
    return {};
  }
}

/* Keys are `<calendarId>|YYYY-MM-DD`, so retention is a string compare against two
 * bounds - no date parsing, and no way for a malformed key to throw here. */
function prune(doc: Doc): Doc {
  const lo = shiftedIso(-KEEP_DAYS);
  const hi = shiftedIso(KEEP_DAYS);
  const out: Doc = {};
  for (const [k, v] of Object.entries(doc)) {
    const day = k.slice(k.lastIndexOf('|') + 1);
    if (day >= lo && day <= hi) out[k] = v;
  }
  return out;
}

function shiftedIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
