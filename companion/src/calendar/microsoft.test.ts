// Run under bare `node --test` with stubbed fetch.
process.env.TZ = 'UTC';

import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import type { CalEvent } from '../protocol/types.ts';
import {
  calendarIdsForAccount,
  googleCalendarId,
  isCalendarId,
  isGoogleCalendarId,
  isMicrosoftCalendarId,
  microsoftCalendarId,
  parseCalendarId,
} from './ids.ts';
import { isMicrosoftClientId } from './microsoft-config.ts';
import {
  MicrosoftApiError,
  MicrosoftAuthError,
  fetchCalendarList,
  fetchEvents,
  refreshAccessToken,
} from './microsoft-api.ts';
import { microsoftReader, key, type DayCache } from './microsoft-reader.ts';
import { googleReader } from './google-reader.ts';
import { catalog } from './catalog.ts';
import { planReaders } from './reader-plan.ts';
import { mergeReaders, type CalendarReader } from './reader.ts';
import {
  normaliseAccounts,
  patchAccountRow,
  refreshTokenKey,
  removeAccountRow,
  upsertAccountRow,
  type Account,
} from '../store/account-model.ts';

const FROM = { year: 2026, month: 9, day: 17 };
const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

interface StubResponse {
  status?: number;
  json?: unknown;
  text?: string;
}

function stubFetch(handler: (url: string, init?: any) => StubResponse) {
  const calls: { url: string; init?: any }[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    calls.push({ url, init });
    const r = handler(url, init);
    const status = r.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => r.json ?? {},
      text: async () => r.text ?? JSON.stringify(r.json ?? {}),
    } as any;
  }) as typeof fetch;
  return calls;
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

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acct-1',
    provider: 'google',
    email: 'alice@bozo.example',
    calendars: [{ id: 'cal-a', title: 'Home', color: '#8A6208', primary: true }],
    calendarsAt: 1,
    authError: null,
    ...overrides,
  };
}

describe('provider-aware calendar ids', () => {
  it('round-trips both provider namespaces and rejects bare ids', () => {
    const google = googleCalendarId('117', 'team@group.v.calendar.google.com');
    const microsoft = microsoftCalendarId('user-1', 'AAMkAGI2:calendar');
    assert.deepEqual(parseCalendarId(google), {
      provider: 'google',
      accountId: '117',
      calendarId: 'team@group.v.calendar.google.com',
    });
    assert.deepEqual(parseCalendarId(microsoft), {
      provider: 'microsoft',
      accountId: 'user-1',
      calendarId: 'AAMkAGI2:calendar',
    });
    assert.equal(parseCalendarId('42'), null);
    assert.equal(isCalendarId(google), true);
    assert.equal(isCalendarId(microsoft), true);
    assert.equal(isCalendarId('42'), false);
    assert.equal(isGoogleCalendarId(microsoft), false);
    assert.equal(isMicrosoftCalendarId(microsoft), true);
  });

  it('lists ids for an account using its provider', () => {
    const ms = account({ provider: 'microsoft', id: 'ms-1' });
    assert.deepEqual(calendarIdsForAccount(ms), ['microsoft:ms-1:cal-a']);
  });
});

describe('microsoft config and account model', () => {
  it('accepts trimmed GUID client ids only', () => {
    assert.equal(isMicrosoftClientId(' 11111111-2222-3333-4444-555555555555 '), true);
    assert.equal(isMicrosoftClientId('ACDEF012-3456-7890-ABCD-EF0123456789'), true);
    assert.equal(isMicrosoftClientId('not-a-guid'), false);
    assert.equal(isMicrosoftClientId('11111111-2222-3333-4444-55555555555'), false);
  });

  it('normalises old rows to google and preserves microsoft rows', () => {
    const rows = normaliseAccounts([
      { id: 'old', email: 'old@bozo.example', calendars: [], calendarsAt: 5, authError: null },
      {
        id: 'ms',
        provider: 'microsoft',
        email: 'ms@bozo.example',
        calendars: [account().calendars[0]],
      },
      { id: 'bad', provider: 'other' },
      null,
    ]);
    assert.equal(rows.length, 3);
    assert.equal(rows[0].provider, 'google');
    assert.equal(rows[0].calendarsAt, 5);
    assert.equal(rows[1].provider, 'microsoft');
    assert.equal(rows[2].provider, 'google');
    assert.equal(refreshTokenKey('google', '117'), 'google_refresh_117');
    assert.equal(refreshTokenKey('microsoft', 'ms'), 'microsoft_refresh_ms');
  });

  it('scopes upsert, patch and remove by provider and id', () => {
    const google = account({ id: 'same', provider: 'google' });
    const microsoft = account({ id: 'same', provider: 'microsoft' });
    let list = upsertAccountRow([], google);
    list = upsertAccountRow(list, microsoft);
    assert.equal(list.length, 2);
    list = upsertAccountRow(list, { ...google, email: 'new@bozo.example' });
    assert.equal(list.length, 2);
    assert.equal(list.find((a) => a.provider === 'google')?.email, 'new@bozo.example');
    assert.equal(list.find((a) => a.provider === 'microsoft')?.email, 'alice@bozo.example');
    list = patchAccountRow(list, 'microsoft', 'same', { authError: 'revoked' });
    assert.equal(list.find((a) => a.provider === 'google')?.authError, null);
    assert.equal(list.find((a) => a.provider === 'microsoft')?.authError, 'revoked');
    list = removeAccountRow(list, 'microsoft', 'same');
    assert.deepEqual(
      list.map((a) => a.provider),
      ['google']
    );
  });
});

describe('catalog and mixed providers', () => {
  it('labels calendars with provider and account', () => {
    const google = account({ id: 'g', provider: 'google', email: 'same@bozo.example' });
    const microsoft = account({ id: 'm', provider: 'microsoft', email: 'same@bozo.example' });
    const list = catalog([microsoft, google]);
    assert.equal(list.length, 2);
    assert.deepEqual(
      list.map((c) => `${c.provider}:${c.accountId}:${c.id}`),
      ['google:g:google:g:cal-a', 'microsoft:m:microsoft:m:cal-a']
    );
  });

  it('plans and merges per-account readers across providers', async () => {
    const plans = planReaders([['google:g:cal-a', 'microsoft:m:cal-a'], ['microsoft:m:cal-b']]);
    assert.deepEqual(
      plans.map((p) => ({
        provider: p.provider,
        accountId: p.accountId,
        slots: p.slotCalendarIds,
      })),
      [
        { provider: 'google', accountId: 'g', slots: [['cal-a'], []] },
        { provider: 'microsoft', accountId: 'm', slots: [['cal-a'], ['cal-b']] },
      ]
    );

    const reader = (title: string, startMin: number): CalendarReader => ({
      async readRange(_slot, _from, dayCount) {
        return Array.from({ length: dayCount }, (_, i) =>
          i === 0 ? [{ startMin, allDay: false, title }] : []
        );
      },
    });
    const merged = mergeReaders([reader('Google', 600), reader('Microsoft', 300)]);
    assert.deepEqual(await merged.readRange(0, FROM, 2), [
      [
        { startMin: 300, allDay: false, title: 'Microsoft' },
        { startMin: 600, allDay: false, title: 'Google' },
      ],
      [],
    ]);
  });
});

describe('microsoft-api', () => {
  it('refreshes with offline scopes and returns the rotated refresh token', async () => {
    const calls = stubFetch(() => ({
      json: { access_token: 'fake-access', expires_in: 3600, refresh_token: 'fake-rotated' },
    }));
    const res = await refreshAccessToken({ clientId: 'client', refreshToken: 'old' });
    assert.equal(res.accessToken, 'fake-access');
    assert.equal(res.refreshToken, 'fake-rotated');
    const body = new URLSearchParams(calls[0].init.body);
    assert.equal(body.get('grant_type'), 'refresh_token');
    assert.equal(body.get('client_id'), 'client');
    assert.equal(body.get('refresh_token'), 'old');
    assert.match(body.get('scope') ?? '', /offline_access/);
    assert.match(body.get('scope') ?? '', /Calendars\.Read/);
  });

  it('splits fatal OAuth failures from transient weather', async () => {
    stubFetch(() => ({ status: 400, json: { error: 'invalid_grant' } }));
    await assert.rejects(
      () => refreshAccessToken({ clientId: 'c', refreshToken: 'r' }),
      (err: unknown) => err instanceof MicrosoftAuthError && err.fatal
    );
    stubFetch(() => ({ status: 503, json: { error: 'temporarily_unavailable' } }));
    await assert.rejects(
      () => refreshAccessToken({ clientId: 'c', refreshToken: 'r' }),
      (err: unknown) => err instanceof MicrosoftApiError && !(err instanceof MicrosoftAuthError)
    );
  });

  it('pages calendar lists and falls back on missing colours', async () => {
    const calls = stubFetch((url) => {
      if (url.includes('skiptoken=2')) {
        return {
          json: {
            value: [{ id: 'cal-2', name: 'Work', hexColor: '#2156CA', isDefaultCalendar: true }],
          },
        };
      }
      return {
        json: {
          value: [{ id: 'cal-1', name: 'Personal' }],
          '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendars?$skiptoken=2',
        },
      };
    });
    const list = await fetchCalendarList('token');
    assert.equal(calls.length, 2);
    assert.deepEqual(list, [
      { id: 'cal-1', title: 'Personal', color: '#888888', primary: false },
      { id: 'cal-2', title: 'Work', color: '#2156CA', primary: true },
    ]);
  });

  it('pages calendarView, skips cancelled items and normalises Graph times', async () => {
    const calls = stubFetch((url) => {
      if (url.includes('page=2')) {
        return {
          json: {
            value: [
              {
                subject: 'Offsite',
                isAllDay: true,
                start: { dateTime: '2026-09-18T00:00:00.0000000', timeZone: 'UTC' },
                end: { dateTime: '2026-09-20T00:00:00.0000000', timeZone: 'UTC' },
              },
            ],
          },
        };
      }
      return {
        json: {
          value: [
            {
              subject: 'Standup',
              start: { dateTime: '2026-09-18T09:30:00.0000000', timeZone: 'UTC' },
              end: { dateTime: '2026-09-18T10:00:00.0000000', timeZone: 'UTC' },
            },
            {
              subject: 'Gone',
              isCancelled: true,
              start: { dateTime: '2026-09-18T11:00:00.0000000' },
            },
          ],
          '@odata.nextLink': 'https://graph.microsoft.com/v1.0/events?page=2',
        },
      };
    });
    const events = await fetchEvents({
      accessToken: 'token',
      calendarId: 'cal/1',
      timeMin: new Date('2026-09-17T00:00:00Z'),
      timeMax: new Date('2026-09-24T00:00:00Z'),
    });
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /\/me\/calendars\/cal%2F1\/calendarView/);
    assert.match(calls[0].url, /startDateTime=/);
    assert.equal(calls[0].init.headers.Prefer, 'outlook.timezone="UTC"');
    assert.equal(calls[1].url, 'https://graph.microsoft.com/v1.0/events?page=2');
    assert.deepEqual(events, [
      { title: 'Standup', startIso: '2026-09-18T09:30:00.000Z' },
      { title: 'Offsite', startDate: '2026-09-18', endDate: '2026-09-20' },
    ]);
  });
});

describe('microsoftReader', () => {
  const reader = (
    opts: {
      cache?: DayCache;
      onAuthState?: (e: string | null) => void;
      accountId?: string;
    } = {}
  ) =>
    microsoftReader({
      accountId: opts.accountId,
      slotCalendarIds: [['cal-a']],
      tokens: { accessToken: async () => 'token' },
      cache: opts.cache,
      onAuthState: opts.onAuthState,
    });

  it('places timed events on their local day and untitled/cancelled correctly', async () => {
    const calls = stubFetch(() => ({
      json: {
        value: [
          {
            subject: 'Standup',
            start: { dateTime: '2026-09-18T09:30:00.0000000', timeZone: 'UTC' },
          },
          {
            subject: 'Gone',
            isCancelled: true,
            start: { dateTime: '2026-09-18T11:00:00.0000000' },
          },
          { start: { dateTime: '2026-09-18T12:00:00.0000000', timeZone: 'UTC' } },
        ],
      },
    }));
    const days = await reader().readRange(0, FROM, 3);
    assert.equal(calls.length, 1);
    assert.deepEqual(days[1], [
      { startMin: 9 * 60 + 30, allDay: false, title: 'Standup' },
      { startMin: 12 * 60, allDay: false, title: '(no title)' },
    ]);
    assert.deepEqual(days[0], []);
  });

  it('spreads multi-day all-day events across the exclusive span', async () => {
    stubFetch((url) =>
      url.includes('page2')
        ? { json: { value: [] } }
        : {
            json: {
              value: [
                {
                  subject: 'Offsite',
                  isAllDay: true,
                  start: { dateTime: '2026-09-18T00:00:00.0000000', timeZone: 'UTC' },
                  end: { dateTime: '2026-09-20T00:00:00.0000000', timeZone: 'UTC' },
                },
              ],
              '@odata.nextLink': 'https://graph.microsoft.com/v1.0/page2',
            },
          }
    );
    const days = await reader().readRange(0, FROM, 4);
    assert.deepEqual(
      days.map((d) => d.length),
      [0, 1, 1, 0]
    );
    assert.deepEqual(days[1][0], { startMin: 0, allDay: true, title: 'Offsite' });
  });

  it('namespaces cache keys per provider/account and falls back on failure', async () => {
    const namespaced = key(microsoftCalendarId('acct', 'cal-a'), FROM);
    const cached = [{ startMin: 600, allDay: false, title: 'From cache' }];
    const { cache, written } = memoryCache({ [namespaced]: cached });
    stubFetch(() => ({ status: 500, json: {} }));
    const days = await reader({ cache, accountId: 'acct' }).readRange(0, FROM, 1);
    assert.deepEqual(days[0], cached);
    assert.deepEqual(written, {});
  });

  it('writes every day of the span, including empty days, under the namespaced key', async () => {
    const { cache, written } = memoryCache();
    stubFetch(() => ({
      json: {
        value: [
          {
            subject: 'One',
            start: { dateTime: '2026-09-17T08:00:00.0000000', timeZone: 'UTC' },
          },
        ],
      },
    }));
    await reader({ cache, accountId: 'acct' }).readRange(0, FROM, 3);
    const prefix = microsoftCalendarId('acct', 'cal-a');
    assert.equal(Object.keys(written).length, 3);
    assert.ok(Object.keys(written).every((k) => k.startsWith(`${prefix}|`)));
    assert.deepEqual(written[key(prefix, { year: 2026, month: 9, day: 18 })], []);
  });

  it('reports fatal 401 once and transient 500 as weather, both from cache', async () => {
    const namespaced = key(microsoftCalendarId('acct', 'cal-a'), FROM);
    const cached = [{ startMin: 60, allDay: false, title: 'Old' }];
    const { cache } = memoryCache({ [namespaced]: cached });

    const fatal: (string | null)[] = [];
    stubFetch(() => ({ status: 401, json: {} }));
    const days = await reader({
      cache,
      accountId: 'acct',
      onAuthState: (e) => fatal.push(e),
    }).readRange(0, FROM, 1);
    assert.deepEqual(fatal, [null, 'token rejected']);
    assert.deepEqual(days[0], cached);

    const weather: (string | null)[] = [];
    stubFetch(() => ({ status: 500, json: {} }));
    const days2 = await reader({
      cache,
      accountId: 'acct',
      onAuthState: (e) => weather.push(e),
    }).readRange(0, FROM, 1);
    assert.deepEqual(weather, [null]);
    assert.deepEqual(days2[0], cached);
  });

  it('keeps reading legacy bare Google cache keys after upgrade', async () => {
    const cached = [{ startMin: 300, allDay: false, title: 'Legacy' }];
    const { cache } = memoryCache({ [key('cal-a', FROM)]: cached });
    stubFetch(() => ({ status: 500, json: {} }));
    const days = await googleReader({
      accountId: 'acct',
      slotCalendarIds: [['cal-a']],
      tokens: { accessToken: async () => 'token' },
      cache,
    }).readRange(0, FROM, 1);
    assert.deepEqual(days[0], cached);
  });

  it('asks for nothing when the slot has no calendars', async () => {
    const calls = stubFetch(() => ({ json: { value: [] } }));
    const r = microsoftReader({
      slotCalendarIds: [[]],
      tokens: { accessToken: async () => 'token' },
    });
    assert.deepEqual(await r.readRange(0, FROM, 2), [[], []]);
    assert.equal(calls.length, 0);
  });
});
