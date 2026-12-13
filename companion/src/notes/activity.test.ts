import assert from 'node:assert/strict';
import test from 'node:test';

import {
  countsByDay,
  dayKey,
  dayKeyFromEpoch,
  emptyLedger,
  hasActivity,
  heatmapWeeks,
  levelOf,
  mergeLedger,
  mergeMissingNotes,
  monthLabels,
  pruneLedger,
  streakOf,
  type ActivityLedger,
  type DayCounts,
} from './activity.ts';

const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);
const epoch = (y: number, m: number, d: number, h = 12) =>
  Math.floor(day(y, m, d, h).getTime() / 1000);

function run(days: DayCounts, end: Date, count: number): void {
  for (let i = 0; i < count; i++) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
    days[dayKey(d)] = (days[dayKey(d)] ?? 0) + 1;
  }
}

test('days are local dates, not UTC instants', () => {
  assert.equal(dayKey(day(2026, 11, 25)), '2026-11-25');
  assert.equal(dayKeyFromEpoch(epoch(2026, 11, 25)), '2026-11-25');
  assert.equal(dayKeyFromEpoch(0, epoch(2026, 11, 25)), '2026-11-25');
});

test('bands are 1 / 2 / 3 / 4+', () => {
  const counts = [0, 1, 2, 3, 4, 6, 7, 99];
  assert.deepEqual(counts.map(levelOf), [0, 1, 2, 3, 4, 4, 4, 4]);
});

test('the ledger counts notes per local day and keeps history with no notes', () => {
  const ledger = mergeMissingNotes(
    emptyLedger(),
    [
      { id: 'a', createdAtEpoch: epoch(2026, 11, 25, 9), durationMs: 1000 },
      { id: 'b', createdAtEpoch: epoch(2026, 11, 25, 20), durationMs: 2000 },
      { id: 'c', createdAtEpoch: epoch(2026, 11, 24), durationMs: 3000 },
    ],
    epoch(2026, 11, 25)
  );
  assert.equal(ledger.seeded, true);
  assert.equal(hasActivity(ledger), true);
  assert.deepEqual(countsByDay(ledger), { '2026-11-25': 2, '2026-11-24': 1 });
});

test('upserting the same note id cannot double count', () => {
  const note = { id: 'same', createdAtEpoch: epoch(2026, 11, 25), durationMs: 1000 };
  let ledger = mergeMissingNotes(emptyLedger(), [note], epoch(2026, 11, 25));
  ledger = mergeLedger(ledger, [note]);
  ledger = mergeLedger(ledger, [note]);
  assert.deepEqual(countsByDay(ledger), { '2026-11-25': 1 });
  assert.equal(ledger.seeded, true);
});

test('a reconciling merge adds unseen notes and keeps known ingest days', () => {
  const ledger: ActivityLedger = {
    v: 1,
    seeded: true,
    notes: { known: { day: '2026-11-24', ms: 1000 } },
  };
  const merged = mergeMissingNotes(
    ledger,
    [
      /* Same id, read after the phone travelled east: its stored day must win. */
      { id: 'known', createdAtEpoch: epoch(2026, 11, 25, 9), durationMs: 1000 },
      { id: 'late', createdAtEpoch: epoch(2026, 11, 20), durationMs: 2500 },
    ],
    epoch(2026, 11, 25)
  );

  assert.deepEqual(merged.notes, {
    known: { day: '2026-11-24', ms: 1000 },
    late: { day: '2026-11-20', ms: 2500 },
  });
  assert.equal(merged.seeded, true);
});

test('an empty ledger is rebuilt from the notes list', () => {
  const seededEmpty: ActivityLedger = { v: 1, seeded: true, notes: {} };
  const merged = mergeMissingNotes(
    seededEmpty,
    [{ id: 'n', createdAtEpoch: epoch(2026, 11, 25), durationMs: 100 }],
    epoch(2026, 11, 25)
  );
  assert.deepEqual(countsByDay(merged), { '2026-11-25': 1 });
});

test('a 53-week grid starts on the Monday before the window and ends today', () => {
  const today = day(2026, 11, 25);
  const weeks = heatmapWeeks({ '2026-11-25': 3 }, today);

  assert.equal(weeks.length, 53);
  assert.equal(weeks[0].cells.find((c) => c !== null)?.key, '2025-11-26');
  assert.equal(weeks[52].cells[2]?.key, '2026-11-25');
  assert.equal(weeks[52].cells[2]?.count, 3);
  assert.equal(weeks[52].cells[3], null);
  assert.ok(weeks[0].cells.slice(0, 2).every((c) => c === null));
});

test('the grid covers a leap day without shifting a weekday', () => {
  const weeks = heatmapWeeks({}, day(2028, 11, 25));
  const leap = weeks.flatMap((w) => w.cells).find((c) => c?.key === '2028-02-29');
  assert.ok(leap);
  assert.equal(leap?.date.getDay(), 2);
});

test('a rolling year drops the duplicated opening month label', () => {
  const labels = monthLabels(heatmapWeeks({}, day(2026, 11, 25)));
  assert.equal(labels[0]?.label, 'DEC');
  assert.equal(labels[labels.length - 1]?.label, 'NOV');
  assert.ok(labels.every((l, i) => i === 0 || l.index > labels[i - 1]!.index));
});

test('a current run counts today, or stays alive from yesterday', () => {
  const today = day(2026, 11, 25);

  const withToday: DayCounts = {};
  run(withToday, today, 3);
  assert.deepEqual(streakOf(withToday, today), { current: 3, best: 3 });

  const throughYesterday: DayCounts = {};
  run(throughYesterday, day(2026, 11, 24), 3);
  assert.deepEqual(streakOf(throughYesterday, today), { current: 3, best: 3 });
});

test('best is the longest run in the year, not the current one', () => {
  const days: DayCounts = {};
  run(days, day(2026, 11, 24), 2);
  run(days, day(2026, 11, 1), 5);
  assert.deepEqual(streakOf(days, day(2026, 11, 25)), { current: 2, best: 5 });
});

test('a run older than the window does not become best', () => {
  const days: DayCounts = {};
  run(days, day(2025, 11, 1), 10);
  assert.deepEqual(streakOf(days, day(2026, 11, 25)), { current: 0, best: 0 });
});

test('pruning keeps the chart year and drops older entries', () => {
  const ledger: ActivityLedger = {
    v: 1,
    seeded: true,
    notes: {
      old: { day: '2025-01-01', ms: 1 },
      kept: { day: '2026-11-20', ms: 1 },
      future: { day: '2027-01-01', ms: 1 },
    },
  };
  const pruned = pruneLedger(ledger, day(2026, 11, 25), 400);
  assert.deepEqual(Object.keys(pruned.notes).sort(), ['future', 'kept']);
  assert.equal(pruned.seeded, true);
});
