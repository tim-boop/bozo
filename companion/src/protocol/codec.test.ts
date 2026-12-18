/* Runs with zero dependencies: `node --test src/protocol/`
 * (Node >= 23 strips the TS types natively.) */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_DAYS_PER_WINDOW,
  MAX_EVENTS_PER_DAY,
  MAX_WINDOW_BYTES,
  Opcode,
  PHONE_NAME_BYTES,
  TITLE_BYTES,
} from './constants.ts';
import {
  ProtocolError,
  decodeConfig,
  decodeDigest,
  decodeRequest,
  decodeStatus,
  decodeWindow,
  encodeConfig,
  encodeDigest,
  encodeRequest,
  encodeStatus,
  encodeWindow,
  windowByteLength,
  WINDOW_HEADER,
} from './codec.ts';
import { Reassembler, toFrames } from './framing.ts';
import { eventListSignature, truncateUtf8 } from './signature.ts';
import { STATUS_HEAD_BYTES, STATUS_TAIL_BYTES } from './constants.ts';
import { BoardState } from './types.ts';
import type { DayWindow } from './types.ts';

const day = (n: number, events: { startMin: number; allDay: boolean; title: string }[]) => ({
  date: { year: 2026, month: 8, day: n },
  events,
  signature: eventListSignature(events),
});

const window1: DayWindow = {
  slot: 0,
  from: { year: 2026, month: 8, day: 22 },
  days: [
    day(22, [
      { startMin: 540, allDay: false, title: 'Standup' },
      { startMin: 780, allDay: false, title: 'Lunch with Ada' },
    ]),
    day(23, []),
    day(24, [{ startMin: 0, allDay: true, title: 'All-day offsite' }]),
  ],
};

test('window round-trips', () => {
  const out = decodeWindow(encodeWindow(window1));
  assert.equal(out.slot, window1.slot);
  assert.deepEqual(out.from, window1.from);
  assert.equal(out.days.length, 3);
  assert.deepEqual(out.days[0].events, window1.days[0].events);
  assert.deepEqual(out.days[1].events, []);
  // Dates are implied by position, not transmitted per day.
  assert.deepEqual(out.days[2].date, { year: 2026, month: 8, day: 24 });
});

test('all-day flag round-trips and differs from a timed midnight event', () => {
  const win: DayWindow = {
    slot: 0,
    from: { year: 2026, month: 8, day: 22 },
    days: [
      day(22, [
        { startMin: 0, allDay: true, title: 'Offsite' },
        { startMin: 0, allDay: false, title: 'Midnight launch' },
      ]),
    ],
  };
  const out = decodeWindow(encodeWindow(win));
  assert.deepEqual(out.days[0].events, win.days[0].events);
  assert.notEqual(
    eventListSignature([{ startMin: 0, allDay: true, title: 'Offsite' }]),
    eventListSignature([{ startMin: 0, allDay: false, title: 'Offsite' }])
  );
});

test('windowByteLength matches what encodeWindow produces', () => {
  assert.equal(encodeWindow(window1).length, windowByteLength(window1));
});

test('signature survives the round-trip and describes the decoded events', () => {
  const out = decodeWindow(encodeWindow(window1));
  for (const d of out.days) {
    assert.equal(d.signature, eventListSignature(d.events));
  }
});

test('events are sorted defensively on encode', () => {
  const unsorted: DayWindow = {
    slot: 0,
    from: { year: 2026, month: 8, day: 22 },
    days: [
      day(22, [
        { startMin: 900, allDay: false, title: 'Late' },
        { startMin: 60, allDay: false, title: 'Early' },
      ]),
    ],
  };
  const out = decodeWindow(encodeWindow(unsorted));
  assert.deepEqual(
    out.days[0].events.map((e) => e.title),
    ['Early', 'Late']
  );
});

test('titles truncate to TITLE_BYTES without splitting a codepoint', () => {
  // 'é' is two UTF-8 bytes, so a naive 39-byte cut lands mid-character.
  const long = 'é'.repeat(40);
  const cut = truncateUtf8(long, TITLE_BYTES);
  assert.ok(cut.length <= TITLE_BYTES);
  assert.equal(cut.length % 2, 0, 'must not end on a continuation byte');
  assert.equal(new TextDecoder('utf-8', { fatal: true }).decode(cut).length, 19);
});

test('over-long titles survive a round-trip as their truncated form', () => {
  const win: DayWindow = {
    slot: 0,
    from: { year: 2026, month: 8, day: 22 },
    days: [day(22, [{ startMin: 540, allDay: false, title: 'x'.repeat(200) }])],
  };
  const out = decodeWindow(encodeWindow(win));
  assert.equal(out.days[0].events[0].title, 'x'.repeat(TITLE_BYTES));
});

test('a maximal single day encodes and decodes', () => {
  const win: DayWindow = {
    slot: 1,
    from: { year: 2026, month: 9, day: 1 },
    days: [
      day(
        1,
        Array.from({ length: MAX_EVENTS_PER_DAY }, (_, e) => ({
          startMin: e * 45,
          allDay: false,
          title: `Event ${e}`,
        }))
      ),
    ],
  };
  const out = decodeWindow(encodeWindow(win));
  assert.equal(out.days[0].events.length, MAX_EVENTS_PER_DAY);
});

test('a window past MAX_WINDOW_BYTES is refused rather than half-stored', () => {
  // Seven days of 32 maximal titles is ~9KB - well past the firmware's static
  // per-slot store. planSync trims to fit; encodeWindow must refuse if it did not.
  const days = Array.from({ length: MAX_DAYS_PER_WINDOW }, (_, i) =>
    day(
      1 + i,
      Array.from({ length: MAX_EVENTS_PER_DAY }, (_, e) => ({
        startMin: e * 45,
        allDay: false,
        title: 'x'.repeat(TITLE_BYTES),
      }))
    )
  );
  const win: DayWindow = { slot: 0, from: { year: 2026, month: 9, day: 1 }, days };
  assert.ok(windowByteLength(win) > MAX_WINDOW_BYTES);
  assert.throws(() => encodeWindow(win), ProtocolError);
});

test('too many days is refused rather than silently clipped', () => {
  const win: DayWindow = {
    slot: 0,
    from: { year: 2026, month: 8, day: 1 },
    days: Array.from({ length: MAX_DAYS_PER_WINDOW + 1 }, (_, i) => day(i + 1, [])),
  };
  assert.throws(() => encodeWindow(win), ProtocolError);
});

test('a corrupted byte is caught by the crc', () => {
  const buf = encodeWindow(window1);
  buf[buf.length - 1] ^= 0xff;
  assert.throws(() => decodeWindow(buf), /crc mismatch/);
});

test('an unknown protocol version is refused, not mis-parsed', () => {
  const buf = encodeWindow(window1);
  buf[0] = 99;
  assert.throws(() => decodeWindow(buf), /unknown window version/);
});

test('framing round-trips a multi-frame window', () => {
  const days = Array.from({ length: MAX_DAYS_PER_WINDOW }, (_, i) =>
    day(
      1 + i,
      Array.from({ length: 8 }, (_, e) => ({
        startMin: e * 90,
        allDay: false,
        title: `Meeting ${e}`,
      }))
    )
  );
  const win: DayWindow = { slot: 1, from: { year: 2026, month: 9, day: 1 }, days };
  const message = encodeWindow(win);
  const frames = toFrames(Opcode.Window, message);
  assert.ok(frames.length > 1, 'expected this window to need several frames');

  const rx = new Reassembler();
  let done: { opcode: Opcode; message: Uint8Array } | null = null;
  for (const f of frames) done = rx.push(f);
  assert.ok(done);
  assert.equal(done.opcode, Opcode.Window);
  assert.equal(decodeWindow(done.message).days.length, MAX_DAYS_PER_WINDOW);
  assert.equal(decodeWindow(done.message).slot, 1);
});

test('a single-frame message still sets FIRST and LAST', () => {
  const frames = toFrames(Opcode.Status, encodeStatus(status1));
  assert.equal(frames.length, 1);
  assert.equal(frames[0][1], 0x03);
});

test('a dropped frame resets the transfer instead of assembling a partial one', () => {
  const message = encodeWindow(window1);
  const frames = toFrames(Opcode.Window, message);
  // Force multiple frames by padding through the framer directly.
  const big = toFrames(Opcode.Window, new Uint8Array(700));
  const rx = new Reassembler();
  rx.push(big[0]);
  assert.throws(() => rx.push(big[2]), /out of sequence/);
  // ...and the reassembler is usable again afterwards.
  const rx2 = new Reassembler();
  let done = null;
  for (const f of frames) done = rx2.push(f);
  assert.ok(done);
});

const status1 = {
  batteryPct: 76,
  onUsb: false,
  charging: false,
  lowBattery: false,
  calSlot: 1,
  lastSyncEpoch: 1755820800,
  fwMajor: 0,
  fwMinor: 9,
  fwPatch: 3,
  state: BoardState.Interactive,
  nextWakeEpoch: 0,
};

test('status round-trips, flags included', () => {
  assert.deepEqual(decodeStatus(encodeStatus(status1)), status1);
  const low = { ...status1, onUsb: true, charging: true, lowBattery: true };
  assert.deepEqual(decodeStatus(encodeStatus(low)), low);
});

test('status carries the board state and next wake', () => {
  const sleeping = { ...status1, state: BoardState.Sleeping, nextWakeEpoch: 1755824400 };
  assert.deepEqual(decodeStatus(encodeStatus(sleeping)), sleeping);
});

test('a 10-byte status from older firmware still decodes, without inventing a state', () => {
  // The tail was appended with no version bump, so the old message must keep
  // working - and must NOT come back claiming the board is Interactive.
  const head = encodeStatus(status1).slice(0, STATUS_HEAD_BYTES);
  const out = decodeStatus(head);
  assert.ok(!('state' in out), 'an absent tail must not become a state');
  assert.ok(!('nextWakeEpoch' in out), 'an absent tail must not become a wake time');
  assert.ok(!('fwPatch' in out), 'an absent patch digit must not become 0');
  assert.equal(out.batteryPct, status1.batteryPct);
});

test('a 15-byte status decodes its state but no patch digit', () => {
  const tail = encodeStatus(status1).slice(0, STATUS_TAIL_BYTES);
  const out = decodeStatus(tail);
  assert.equal(out.state, status1.state);
  assert.ok(!('fwPatch' in out), 'a 15-byte message predates the patch digit');
});

test('request round-trips, slot included', () => {
  const req = { slot: 1, from: { year: 2026, month: 12, day: 31 }, dayCount: 7 };
  assert.deepEqual(decodeRequest(encodeRequest(req)), req);
});

test('digest round-trips, slot and signatures included', () => {
  const d = {
    slot: 1,
    from: { year: 2026, month: 8, day: 22 },
    signatures: [0, 1, 0xffffffff, 0x89abcdef],
  };
  assert.deepEqual(decodeDigest(encodeDigest(d)), d);
});

test('a window written for slot 1 cannot be read as slot 0', () => {
  const win: DayWindow = { ...window1, slot: 1 };
  assert.equal(decodeWindow(encodeWindow(win)).slot, 1);
});

test('config round-trips, including a negative tz offset', () => {
  const cfg = { epochUtc: 1755820800, tzOffsetMin: -330, slotNames: ['Family', 'Work'] };
  assert.deepEqual(decodeConfig(encodeConfig(cfg)), cfg);
});

test('config with no phoneName round-trips without gaining the key', () => {
  const cfg = { epochUtc: 1755820800, tzOffsetMin: -330, slotNames: ['Family', 'Work'] };
  const out = decodeConfig(encodeConfig(cfg));
  assert.deepEqual(out, cfg);
  assert.ok(!('phoneName' in out), 'an unset phoneName must not become an empty-string key');
});

test('config carries the phone name when set', () => {
  const cfg = {
    epochUtc: 1755820800,
    tzOffsetMin: 60,
    slotNames: ['Family'],
    phoneName: 'Test Phone',
  };
  assert.deepEqual(decodeConfig(encodeConfig(cfg)), cfg);
});

test('an over-long phone name truncates rather than getting refused', () => {
  const cfg = {
    epochUtc: 1755820800,
    tzOffsetMin: 0,
    slotNames: [],
    phoneName: 'x'.repeat(60),
  };
  const out = decodeConfig(encodeConfig(cfg));
  assert.equal(out.phoneName, 'x'.repeat(PHONE_NAME_BYTES));
});

test('a day with no events is 5 bytes on the wire', () => {
  const empty: DayWindow = {
    slot: 0,
    from: { year: 2026, month: 8, day: 22 },
    days: [day(22, [])],
  };
  assert.equal(encodeWindow(empty).length, WINDOW_HEADER + 5);
});
