/* A year of note-taking, as pure data. Days are local calendar days, not UTC
 * instants: a note recorded at 01:00 belongs to the day the person experienced,
 * and travel must not move last month's squares. The ledger keys notes by their
 * stable phone id, so a re-pulled note cannot count twice and a deleted one
 * stays counted. No React, no storage - activity-store.ts and the tests own
 * those seams. */

export const ACTIVITY_BANDS = [1, 2, 3, 4] as const;
export const HEATMAP_WEEKS = 53;
export const MONTH_LABELS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;
export const WEEKDAY_LABELS = ['MON', '', 'WED', '', 'FRI', '', 'SUN'] as const;

/* One recording, kept after the note itself is gone. `day` is the local
 * YYYY-MM-DD at ingest; `ms` is only there for a later "time recorded" stat. */
export type ActivityEntry = { day: string; ms: number };

export type ActivityLedger = {
  v: 1;
  seeded: boolean;
  notes: Record<string, ActivityEntry>;
};

/* The subset of VoiceNote the ledger needs, so this module never imports the
 * app types. */
export type ActivityNote = {
  id: string;
  createdAtEpoch: number;
  durationMs: number;
};

export type DayCounts = Record<string, number>;
export type HeatCell = { date: Date; key: string; count: number };
export type HeatWeek = { cells: Array<HeatCell | null> };
export type Streak = { current: number; best: number };

export function emptyLedger(): ActivityLedger {
  return { v: 1, seeded: false, notes: {} };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/* Local date, deliberately not toISOString(). See the file comment. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function dayKeyFromEpoch(
  epochSec: number,
  fallbackSec = Math.floor(Date.now() / 1000)
): string {
  return dayKey(new Date((epochSec > 0 ? epochSec : fallbackSec) * 1000));
}

/* Calendar arithmetic, not milliseconds: a DST day is 23 or 25 hours long. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function levelOf(count: number): number {
  let level = 0;
  for (const band of ACTIVITY_BANDS) if (count >= band) level++;
  return level;
}

export function countsByDay(ledger: ActivityLedger): DayCounts {
  const days: DayCounts = {};
  for (const entry of Object.values(ledger.notes)) {
    days[entry.day] = (days[entry.day] ?? 0) + 1;
  }
  return days;
}

/* 53 Monday-aligned columns ending today. Cells before the 365-day window and
 * after today are null so the first and last weeks keep their weekday rows. */
export function heatmapWeeks(days: DayCounts, today: Date, weeks = HEATMAP_WEEKS): HeatWeek[] {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = addDays(end, -364);
  const gridStart = addDays(start, -((start.getDay() + 6) % 7));
  const out: HeatWeek[] = [];

  for (let w = 0; w < weeks; w++) {
    const cells: Array<HeatCell | null> = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(gridStart, w * 7 + i);
      if (date.getTime() < start.getTime() || date.getTime() > end.getTime()) {
        cells.push(null);
      } else {
        const key = dayKey(date);
        cells.push({ date, key, count: days[key] ?? 0 });
      }
    }
    out.push({ cells });
  }
  return out;
}

/* Month names at the week a month first appears. A rolling year can contain the
 * same month at both ends; the opening label is dropped so NOV does not appear
 * twice. */
export function monthLabels(weeks: HeatWeek[]): Array<{ index: number; label: string }> {
  const labels: Array<{ index: number; label: string }> = [];
  let lastMonth = -1;

  weeks.forEach((week, index) => {
    const first = week.cells.find((cell) => cell !== null);
    if (!first || first.date.getMonth() === lastMonth) return;
    const month = first.date.getMonth();
    labels.push({ index, label: MONTH_LABELS[month] ?? '' });
    lastMonth = month;
  });

  if (labels.length > 1 && labels[0].label === labels[labels.length - 1].label) {
    labels.shift();
  }
  return labels;
}

/* A missed today does not break the run until tomorrow: from is today when it
 * has a note, otherwise yesterday. Best is the longest run inside the same
 * rolling year the chart draws. */
export function streakOf(days: DayCounts, today: Date): Streak {
  const active = (date: Date) => (days[dayKey(date)] ?? 0) > 0;
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const from = active(end) ? end : addDays(end, -1);

  let current = 0;
  while (current < 366 && active(addDays(from, -current))) current++;

  let best = 0;
  let run = 0;
  for (let i = 364; i >= 0; i--) {
    if (active(addDays(end, -i))) {
      run++;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }

  return { current, best: Math.max(best, current) };
}

/* Upsert by note id: retrying a save or re-pulling after a failed ACK cannot
 * double-count. The day is captured once; a later seed with the same id keeps
 * the stored day unless the note's epoch is actually known. */
export function mergeLedger(
  ledger: ActivityLedger,
  notes: ActivityNote[],
  fallbackSec = Math.floor(Date.now() / 1000)
): ActivityLedger {
  const next: ActivityLedger = {
    v: 1,
    seeded: ledger.seeded,
    notes: { ...ledger.notes },
  };

  for (const note of notes) {
    const known = next.notes[note.id];
    const day =
      note.createdAtEpoch > 0
        ? dayKeyFromEpoch(note.createdAtEpoch)
        : (known?.day ?? dayKeyFromEpoch(0, fallbackSec));
    next.notes[note.id] = { day, ms: Math.max(0, Math.round(note.durationMs)) };
  }
  return next;
}

/* Add only the notes the ledger has never seen. A known id keeps the day it was
 * first ingested: re-deriving it in another timezone would move old squares. */
export function mergeMissingNotes(
  ledger: ActivityLedger,
  notes: ActivityNote[],
  fallbackSec = Math.floor(Date.now() / 1000)
): ActivityLedger {
  const next: ActivityLedger = { v: 1, seeded: true, notes: { ...ledger.notes } };
  for (const note of notes) {
    if (next.notes[note.id]) continue;
    next.notes[note.id] = {
      day: dayKeyFromEpoch(note.createdAtEpoch, fallbackSec),
      ms: Math.max(0, Math.round(note.durationMs)),
    };
  }
  return next;
}

/* The ledger only needs the chart's window plus slack; 400 days keeps a new
 * note that arrives late from an offline board inside the year. */
export function pruneLedger(ledger: ActivityLedger, today: Date, keepDays = 400): ActivityLedger {
  const cutoff = dayKey(addDays(today, -keepDays));
  const notes: Record<string, ActivityEntry> = {};
  for (const [id, entry] of Object.entries(ledger.notes)) {
    if (entry.day >= cutoff) notes[id] = entry;
  }
  return { v: 1, seeded: ledger.seeded, notes };
}

export function hasActivity(ledger: ActivityLedger): boolean {
  return Object.keys(ledger.notes).length > 0;
}
