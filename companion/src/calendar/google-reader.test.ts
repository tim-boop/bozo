// Run under bare `node --test` with stubbed fetch.
process.env.TZ = 'UTC';

import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import type { CalEvent } from '../protocol/types.ts';
import { googleReader, key, type DayCache } from './google-reader.ts';
import { GoogleAuthError } from './google-api.ts';
import { googleCalendarId, parseCalendarId } from './ids.ts';

const FROM = { year: 2026, month: 9, day: 17 };
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Answer every Calendar API call with these items; record what was asked. */
function stubEvents(items: unknown[], opts: { fail?: boolean; status?: number } = {}) {
  const calls: string[] = [];
  globalThis.fetch = (async (input: any) => {
    calls.push(String(input));
    if (opts.fail) {
      return { ok: false, status: opts.status ?? 500, json: async () => ({}) } as any;
    }
    return { ok: true, status: 200, json: async () => ({ items }) } as any;
  }) as typeof fetch;
  return calls;
}

function reader(opts: { cache?: DayCache; onAuthState?: (e: string | null) => void } = {}) {
  return googleReader({
    slotCalendarIds: [['cal-a']],
    tokens: { accessToken: async () => 'token' },
    cache: opts.cache,
    onAuthState: opts.onAuthState,
  });
}

function memoryCache(seed: Record<string, CalEvent[]> = {}) {
  const store: Record<string, CalEvent[]> = { ...seed };
  const written: Record<string, CalEvent[]> = {};
  const cache: DayCache = {
    async read(keys) {
      const out: Record<string, CalEvent[]> = {};
      for (const k of keys) if (store[k]) out[k] = store[k];
      return out;
    },
    async write(entries) {
      Object.assign(store, entries);
      Object.assign(written, entries);
    },
  };
  return { cache, store, written };
}

describe('calendar ids', () => {
  it('round-trips a google id and rejects a bare one', () => {
    const id = googleCalendarId('117', 'team@group.v.calendar.google.com');
    assert.deepEqual(parseCalendarId(id), {
      provider: 'google',
      accountId: '117',
      calendarId: 'team@group.v.calendar.google.com',
    });
    assert.equal(parseCalendarId('42'), null);
  });
});

describe('googleReader', () => {
  it('places a timed event on its local day, in minutes from local midnight', async () => {
    stubEvents([{ summary: 'Standup', start: { dateTime: '2026-09-18T09:30:00Z' } }]);
    const days = await reader().readRange(0, FROM, 3);
    assert.deepEqual(days[1], [{ startMin: 9 * 60 + 30, allDay: false, title: 'Standup' }]);
    assert.deepEqual(days[0], []);
  });

  it('paints a multi-day all-day event onto every day of its exclusive span', async () => {
    stubEvents([
      { summary: 'Offsite', start: { date: '2026-09-18' }, end: { date: '2026-09-20' } },
    ]);
    const days = await reader().readRange(0, FROM, 4);
    assert.deepEqual(
      days.map((d) => d.length),
      [0, 1, 1, 0]
    );
    assert.deepEqual(days[1][0], { startMin: 0, allDay: true, title: 'Offsite' });
  });

  it('keeps a timed midnight event distinct from an all-day event', async () => {
    stubEvents([{ summary: 'Midnight launch', start: { dateTime: '2026-09-17T00:00:00Z' } }]);
    const days = await reader().readRange(0, FROM, 1);
    assert.deepEqual(days[0], [{ startMin: 0, allDay: false, title: 'Midnight launch' }]);
  });

  it('drops cancelled instances and titles the untitled', async () => {
    stubEvents([
      { status: 'cancelled', start: { dateTime: '2026-09-17T10:00:00Z' } },
      { start: { dateTime: '2026-09-17T11:00:00Z' } },
    ]);
    const days = await reader().readRange(0, FROM, 1);
    assert.deepEqual(days[0], [{ startMin: 11 * 60, allDay: false, title: '(no title)' }]);
  });

  it('caches every day of the span, including the empty ones', async () => {
    const { cache, written } = memoryCache();
    stubEvents([{ summary: 'One', start: { dateTime: '2026-09-17T08:00:00Z' } }]);
    await reader({ cache }).readRange(0, FROM, 3);
    assert.equal(Object.keys(written).length, 3);
    assert.deepEqual(written[key('cal-a', { year: 2026, month: 9, day: 18 })], []);
  });

  // A failed fetch must fall back to cache rather than sending an empty day
  // whose signature the board would persist as current.
  it('falls back to the cache when the request fails', async () => {
    const cached = [{ startMin: 600, allDay: false, title: 'From cache' }];
    const { cache } = memoryCache({ [key('cal-a', FROM)]: cached });
    stubEvents([], { fail: true });
    const days = await reader({ cache }).readRange(0, FROM, 1);
    assert.deepEqual(days[0], cached);
  });

  it('reports a dead token once, and still answers from the cache', async () => {
    const seen: (string | null)[] = [];
    const { cache } = memoryCache({
      [key('cal-a', FROM)]: [{ startMin: 60, allDay: false, title: 'Old' }],
    });
    const r = googleReader({
      slotCalendarIds: [['cal-a']],
      tokens: {
        accessToken: async () => {
          throw new GoogleAuthError('invalid_grant');
        },
      },
      cache,
      onAuthState: (e) => seen.push(e),
    });
    const days = await r.readRange(0, FROM, 1);
    assert.deepEqual(seen, ['invalid_grant']);
    assert.deepEqual(days[0], [{ startMin: 60, allDay: false, title: 'Old' }]);
  });

  it('asks for nothing at all when the slot has no google calendars', async () => {
    const calls = stubEvents([]);
    const r = googleReader({
      slotCalendarIds: [[]],
      tokens: { accessToken: async () => 'token' },
    });
    assert.deepEqual(await r.readRange(0, FROM, 2), [[], []]);
    assert.equal(calls.length, 0);
  });
});
