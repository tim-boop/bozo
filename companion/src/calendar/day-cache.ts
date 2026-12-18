/* Last known events per provider/account/calendar/day, so a failed read is not an
 * empty day. One AsyncStorage document keeps reads and writes to one I/O each. */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { CalEvent } from '../protocol/types.ts';
import type { DayCache } from './provider-reader.ts';

const KEY = 'eink-calendar/google-days/v1';
const KEEP_DAYS = 35;

type Doc = Record<string, CalEvent[]>;

/* Serialise read-modify-write across concurrent readers and providers. */
let tail: Promise<unknown> = Promise.resolve();

export const dayCache: DayCache = {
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
        /* A failed write is a cache miss later, not a failure now. */
      }
    });
    return tail as Promise<void>;
  },
};

/** Drop every cached day for the given namespace prefixes (full slot ids). */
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
