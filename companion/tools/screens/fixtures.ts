/* Synthetic data for the README screenshots. Every string in this file is
 * public the moment it lands, so none of it may come from a real account,
 * device, calendar or note. Domains use the reserved .example TLD. */

import { BoardState, type CalDate, type CalEvent } from '../../src/protocol/types.ts';
import type { ActivityLedger } from '../../src/notes/activity.ts';
import type { VoiceNote } from '../../src/notes/types.ts';
import type { BoardRecord } from '../../src/store/boardstatus.ts';
import type { GoogleAccount } from '../../src/store/accounts.ts';
import type { Settings } from '../../src/store/settings.ts';

/* Proves the release bundle never contains fixture data. */
export const SENTINEL = 'BOZO_SCREENSHOT_FIXTURE_SENTINEL_7f3a';

/* Thursday 10 December 2026, 09:42 UTC. The browser clock is pinned here. */
export const NOW = Date.UTC(2026, 11, 10, 9, 42, 0);
export const TODAY: CalDate = { year: 2026, month: 12, day: 10 };

const seconds = (ms: number) => Math.floor(ms / 1000);
const minutesAgo = (mins: number) => seconds(NOW) - mins * 60;

const ACCOUNT_HOME = 'acct-jules';
const ACCOUNT_STUDIO = 'acct-robin';
const CALENDAR_HOME = 'jules.home@bozo.example';
const CALENDAR_STUDIO = 'robin.studio@bozo.example';
const calendarId = (account: string, calendar: string) => `google:${account}:${calendar}`;

const ASR_MODEL = 'whisper-tiny-en-q5';

export const SETTINGS: Settings = {
  deviceId: '02:00:00:00:00:01',
  deviceName: 'bozo',
  phoneName: 'Phone',
  slots: [
    {
      name: 'Personal',
      calendarIds: [calendarId(ACCOUNT_HOME, CALENDAR_HOME)],
      enabled: true,
    },
    {
      name: 'Work',
      calendarIds: [calendarId(ACCOUNT_STUDIO, CALENDAR_STUDIO)],
      enabled: true,
    },
  ],
  accentId: 'mustard',
  theme: 'dark',
  asrModelId: ASR_MODEL,
  autoSync: true,
  backgroundSync: true,
};

export const ACCOUNTS: GoogleAccount[] = [
  {
    id: ACCOUNT_HOME,
    provider: 'google',
    email: 'jules@bozo.example',
    calendars: [
      {
        id: CALENDAR_HOME,
        title: 'Home',
        color: '#8A6208',
        primary: true,
      },
    ],
    calendarsAt: NOW - 3 * 60 * 60_000,
    authError: null,
  },
  {
    id: ACCOUNT_STUDIO,
    provider: 'google',
    email: 'robin@bozo.example',
    calendars: [
      {
        id: CALENDAR_STUDIO,
        title: 'Studio',
        color: '#2156CA',
        primary: true,
      },
    ],
    calendarsAt: NOW - 3 * 60 * 60_000,
    authError: null,
  },
];

export const BOARD: BoardRecord = {
  at: NOW - 2 * 60_000,
  status: {
    batteryPct: 78,
    onUsb: false,
    charging: false,
    lowBattery: false,
    calSlot: 0,
    lastSyncEpoch: minutesAgo(12),
    fwMajor: 1,
    fwMinor: 2,
    fwPatch: 0,
    state: BoardState.Sleeping,
    nextWakeEpoch: seconds(NOW) + 18 * 60,
  },
};

/* The shape of SyncRecord, kept local so the fixture does not teach the app
 * store a second type. */
export const LAST_SYNC = {
  at: NOW - 12 * 60_000,
  outcome: 'synced' as const,
  daysSent: 7,
  background: false,
};

function peaks(seed: number): number[] {
  return Array.from({ length: 40 }, (_, i) => {
    const v = Math.abs(Math.sin((i + seed) * 0.55) * Math.sin((i + seed) * 0.17));
    return Math.round(Math.max(0.08, v) * 100) / 100;
  });
}

function note(
  id: string,
  deviceNoteId: number,
  minsAgo: number,
  durationMs: number,
  transcript: string,
  seed: number
): VoiceNote {
  return {
    id,
    deviceNoteId,
    createdAtEpoch: minutesAgo(minsAgo),
    durationMs,
    wavUri: `file:///documents/notes/${id}.wav`,
    transcript,
    status: 'ready',
    modelId: ASR_MODEL,
    inferenceMs: 640 + seed * 53,
    peaks: peaks(seed),
  };
}

export const NOTES: VoiceNote[] = [
  note('note-a1', 41, 27, 5400, 'Ask about the spare key for the balcony.', 1),
  note('note-a2', 40, 50, 7200, 'Pick up the parcel before six.', 2),
  note('note-b1', 39, 15 * 60 + 2, 6100, 'Book the bike service for Friday.', 3),
  note('note-b2', 38, 21 * 60 + 37, 4800, 'Water the plants before the weekend.', 4),
  note('note-c1', 37, 49 * 60 + 32, 8300, 'Call the dentist about the filling.', 5),
  note('note-c2', 36, 64 * 60 + 17, 5600, 'Milk, coffee, and bin bags.', 6),
];

function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/* Deterministic 0..1 noise for a day or week index. A hash rather than a
 * sequential PRNG: a day's draw must not depend on how many draws the days
 * before it happened to use. */
function noise(n: number): number {
  let x = Math.imul((n + 1) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4_294_967_296;
}

/* A year that looks lived in: quiet weeks, short bursts, and varying note
 * counts. Reroll by changing the seed; never use Math.random() here. */
const HISTORY_SEED = 12;
const ledger: Record<string, { day: string; ms: number }> = {};
const historyStart = NOW - 364 * 86_400_000;
const historyEnd = NOW - 4 * 86_400_000;
for (let i = 0; historyStart + i * 86_400_000 <= historyEnd; i++) {
  const d = new Date(historyStart + i * 86_400_000);
  const dow = d.getUTCDay();
  const weekend = dow === 0 || dow === 6;
  const week = noise(Math.floor(i / 7) * 31 + HISTORY_SEED * 17);
  const chance = Math.min(0.92, (weekend ? 0.26 : 0.5) * (0.55 + week * 0.75));
  if (noise(i * 131 + HISTORY_SEED * 977) > chance) continue;

  const roll = noise(i * 733 + HISTORY_SEED * 313);
  const count = roll < 0.64 ? 1 : roll < 0.88 ? 2 : roll < 0.97 ? 3 : 4;
  for (let k = 0; k < count; k++) {
    ledger[`history-${i}-${k}`] = {
      day: dayKey(d),
      ms: 4200 + Math.round(noise(i * 17 + k * 97) * 5200),
    };
  }
}
for (const n of NOTES) {
  ledger[n.id] = { day: dayKey(new Date(n.createdAtEpoch * 1000)), ms: n.durationMs };
}

export const ACTIVITY: ActivityLedger = { v: 1, seeded: true, notes: ledger };

const date = (day: number): CalDate => ({ year: 2026, month: 12, day });
const dayKeyOf = (d: CalDate) => `${d.year}-${d.month}-${d.day}`;
const ev = (startMin: number, title: string, allDay = false): CalEvent => ({
  startMin,
  allDay,
  title,
});

export const EVENTS_BY_SLOT: Record<number, Record<string, CalEvent[]>> = {
  0: {
    [dayKeyOf(date(9))]: [ev(18 * 60, 'Pottery class')],
    [dayKeyOf(date(10))]: [
      ev(9 * 60, 'Design review'),
      ev(11 * 60 + 30, 'Dentist'),
      ev(14 * 60, 'Market run'),
      ev(18 * 60 + 30, 'Dinner with friends'),
    ],
    [dayKeyOf(date(11))]: [ev(10 * 60, 'Coffee catch-up'), ev(15 * 60, 'Bike service')],
    [dayKeyOf(date(12))]: [ev(11 * 60, 'Farmers market')],
    [dayKeyOf(date(13))]: [ev(16 * 60, 'Sunday walk')],
  },
  1: {
    [dayKeyOf(date(9))]: [ev(16 * 60 + 30, 'Handover')],
    [dayKeyOf(date(10))]: [
      ev(9 * 60 + 30, 'Standup'),
      ev(11 * 60, 'Roadmap review'),
      ev(15 * 60 + 30, 'Focus block'),
    ],
    [dayKeyOf(date(11))]: [ev(10 * 60, 'Retrospective')],
    [dayKeyOf(date(14))]: [ev(13 * 60, 'Planning')],
  },
};

export const STORAGE_KEYS = {
  settings: 'eink-calendar/settings/v1',
  accounts: 'eink-calendar/accounts/v1',
  board: 'eink-calendar/boardstatus/v1',
  lastSync: 'eink-calendar/lastsync/v1',
  notes: 'bozo.notes.v1',
  activity: 'bozo.note-activity.v1',
} as const;
