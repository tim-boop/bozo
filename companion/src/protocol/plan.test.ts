import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_DAYS_PER_WINDOW,
  MAX_EVENTS_PER_DAY,
  MAX_WINDOW_BYTES,
  TITLE_BYTES,
} from './constants.ts';
import { windowByteLength } from './codec.ts';
import { planSync } from './plan.ts';
import { eventListSignature } from './signature.ts';
import type { CalEvent, DayWindow, DeviceDigest } from './types.ts';

const mk = (dayNum: number, events: CalEvent[]) => ({
  date: { year: 2026, month: 8, day: dayNum },
  events,
  signature: eventListSignature(events),
});

const local = (n: number, mutate: (i: number) => CalEvent[] = () => [], slot = 0): DayWindow => ({
  slot,
  from: { year: 2026, month: 8, day: 1 },
  days: Array.from({ length: n }, (_, i) => mk(1 + i, mutate(i))),
});

const digestOf = (win: DayWindow): DeviceDigest => ({
  slot: win.slot,
  from: win.from,
  signatures: win.days.map((d) => d.signature),
});

test('no digest means send everything (first pair / reflashed board)', () => {
  const win = local(5);
  const plan = planSync(win, null);
  assert.equal(plan.reason, 'no-digest');
  assert.equal(plan.window?.days.length, 5);
});

test('a matching digest sends nothing at all', () => {
  const win = local(7);
  const plan = planSync(win, digestOf(win));
  assert.equal(plan.reason, 'up-to-date');
  assert.equal(plan.window, null);
  assert.equal(plan.skipped, 7);
});

test('one changed day in the middle sends exactly that day', () => {
  const win = local(7);
  const digest = digestOf(win);
  digest.signatures[3] = 0xdeadbeef;
  const plan = planSync(win, digest);
  assert.equal(plan.reason, 'changed');
  assert.deepEqual(plan.window?.from, { year: 2026, month: 8, day: 4 });
  assert.equal(plan.window?.days.length, 1);
  assert.equal(plan.skipped, 6);
});

test('two distant changed days send one contiguous span covering both', () => {
  const win = local(7);
  const digest = digestOf(win);
  digest.signatures[1] = 0x1;
  digest.signatures[5] = 0x2;
  const plan = planSync(win, digest);
  // days 2..6 inclusive - carries three clean days rather than two transfers
  assert.deepEqual(plan.window?.from, { year: 2026, month: 8, day: 2 });
  assert.equal(plan.window?.days.length, 5);
});

test('days the device has never seen count as dirty', () => {
  const win = local(5);
  // Device only holds the first two days.
  const plan = planSync(win, {
    slot: 0,
    from: win.from,
    signatures: win.days.slice(0, 2).map((d) => d.signature),
  });
  assert.equal(plan.reason, 'changed');
  assert.deepEqual(plan.window?.from, { year: 2026, month: 8, day: 3 });
  assert.equal(plan.window?.days.length, 3);
});

test('a real content edit is detected through the signature', () => {
  const before = local(3, () => [{ startMin: 540, allDay: false, title: 'Standup' }]);
  const digest = digestOf(before);
  const after = local(3, (i) =>
    i === 1
      ? [{ startMin: 540, allDay: false, title: 'Standup (moved)' }]
      : [{ startMin: 540, allDay: false, title: 'Standup' }]
  );
  const plan = planSync(after, digest);
  assert.equal(plan.window?.days.length, 1);
  assert.deepEqual(plan.window?.from, { year: 2026, month: 8, day: 2 });
});

test('a span is capped at MAX_DAYS_PER_WINDOW', () => {
  const win = local(30);
  const plan = planSync(win, null);
  assert.equal(plan.window?.days.length, MAX_DAYS_PER_WINDOW);
});

test('a digest for the OTHER slot is ignored, not trusted', () => {
  // Trusting it would mark every day clean against a different calendar's hashes -
  // the panel would then show slot 1's stale events under slot 0's name forever.
  const win = local(4, () => [{ startMin: 540, allDay: false, title: 'Standup' }], 0);
  const other = digestOf(local(4, () => [{ startMin: 540, allDay: false, title: 'Standup' }], 1));
  const plan = planSync(win, other);
  assert.equal(plan.reason, 'no-digest');
  assert.equal(plan.window?.days.length, 4);
  assert.equal(plan.window?.slot, 0);
});

test('a span is trimmed from the far end to fit MAX_WINDOW_BYTES', () => {
  // Every day maximal: the span cannot be sent whole, and what IS sent must start
  // at the earliest dirty day (the one the panel is most likely showing).
  const heavy = local(MAX_DAYS_PER_WINDOW, () =>
    Array.from({ length: MAX_EVENTS_PER_DAY }, (_, e) => ({
      startMin: e * 45,
      allDay: false,
      title: 'x'.repeat(TITLE_BYTES),
    }))
  );
  const plan = planSync(heavy, null);
  assert.ok(plan.window);
  assert.ok(plan.window.days.length < MAX_DAYS_PER_WINDOW, 'expected a trim');
  assert.ok(windowByteLength(plan.window) <= MAX_WINDOW_BYTES);
  assert.deepEqual(plan.window.from, { year: 2026, month: 8, day: 1 });
  assert.equal(plan.skipped, MAX_DAYS_PER_WINDOW - plan.window.days.length);
});

test('an empty local window is a no-op, not a crash', () => {
  const plan = planSync({ slot: 0, from: { year: 2026, month: 8, day: 1 }, days: [] }, null);
  assert.equal(plan.window, null);
  assert.equal(plan.reason, 'up-to-date');
});
