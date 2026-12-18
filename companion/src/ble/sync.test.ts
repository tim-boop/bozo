/* End-to-end sync against a fake board. This is the test that pays for the
 * transport interface: the whole flow - config, digest, diff, framing,
 * reassembly, mid-session request - runs under `node --test` with no phone, no
 * Bluetooth and no charged device. */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CHAR_CONFIG,
  CHAR_DIGEST,
  CHAR_REQUEST,
  CHAR_WINDOW,
  Opcode,
} from '../protocol/constants.ts';
import { decodeConfig, decodeWindow, encodeDigest, encodeRequest } from '../protocol/codec.ts';
import { Reassembler, toFrames } from '../protocol/framing.ts';
import { eventListSignature } from '../protocol/signature.ts';
import { fixtureReader } from '../calendar/reader.ts';
import type { BleTransport, NotifyHandler } from './transport.ts';
import type { CalEvent, DayWindow, DeviceDigest, WindowRequest } from '../protocol/types.ts';
import { runSync } from './sync.ts';

const FIXTURE: Record<string, CalEvent[]> = {
  '2026-8-22': [
    { startMin: 540, allDay: false, title: 'Standup' },
    { startMin: 780, allDay: false, title: 'Lunch with Ada' },
  ],
  '2026-8-23': [{ startMin: 600, allDay: false, title: 'Dentist' }],
  '2026-8-25': [{ startMin: 1080, allDay: false, title: 'Dinner' }],
};

interface FakeOpts {
  present?: boolean;
  /** Digests the board volunteers on subscribe, one entry per slot it knows. */
  digests?: DeviceDigest[];
  requestAfterWindow?: WindowRequest;
}

/* A fake board. Mirrors what the firmware side must do: reassemble frames per
 * characteristic, decode, and hold the days per slot. */
class FakeBoard implements BleTransport {
  received: DayWindow[] = [];
  config: ReturnType<typeof decodeConfig> | null = null;
  connected = false;
  disconnected = false;

  private handler: NotifyHandler | null = null;
  private rx = new Reassembler();
  private opts: FakeOpts;

  constructor(opts: FakeOpts = {}) {
    this.opts = opts;
  }

  async scan() {
    if (this.opts.present === false) return null;
    return { id: 'AA:BB:CC', name: 'bozo', rssi: -54 };
  }

  async connect() {
    this.connected = true;
  }

  async subscribe(handler: NotifyHandler) {
    this.handler = handler;
    // The board pushes each slot's digest right after the link comes up.
    for (const digest of this.opts.digests ?? []) {
      setTimeout(() => {
        for (const f of toFrames(Opcode.Digest, encodeDigest(digest))) {
          this.handler?.(CHAR_DIGEST, f);
        }
      }, 5);
    }
    return () => {
      this.handler = null;
    };
  }

  async writeFrame(char: string, frame: Uint8Array) {
    if (char === CHAR_CONFIG) {
      const done = new Reassembler().push(frame);
      if (done) this.config = decodeConfig(done.message);
      return;
    }
    if (char !== CHAR_WINDOW) return;

    const done = this.rx.push(frame);
    if (!done) return;
    this.received.push(decodeWindow(done.message));

    const req = this.opts.requestAfterWindow;
    if (req && this.received.length === 1) {
      setTimeout(() => {
        for (const f of toFrames(Opcode.Request, encodeRequest(req))) {
          this.handler?.(CHAR_REQUEST, f);
        }
      }, 5);
    }
  }

  async disconnect() {
    this.disconnected = true;
    this.connected = false;
  }
}

/* One slot by default. The device supports two, but a test that exercises both at
 * once obscures what it is actually asserting - there is a dedicated two-slot test
 * below for the part that only shows up with two. */
const base = (board: BleTransport) => ({
  transport: board,
  reader: fixtureReader(FIXTURE),
  from: { year: 2026, month: 8, day: 22 },
  dayCount: 5,
  slotNames: ['Family'],
  nowEpoch: 1755820800,
  tzOffsetMin: 60,
  digestTimeoutMs: 200,
  lingerMs: 60,
});

const sigsFor = (keys: string[]) => keys.map((k) => eventListSignature(FIXTURE[k] ?? []));
const WEEK = ['2026-8-22', '2026-8-23', '2026-8-24', '2026-8-25', '2026-8-26'];

test('a board with nothing cached receives the whole window', async () => {
  const board = new FakeBoard();
  const res = await runSync(base(board));

  assert.equal(res.outcome, 'synced');
  assert.equal(res.daysSent, 5);
  assert.equal(board.received.length, 1);
  assert.equal(board.received[0].slot, 0);
  assert.equal(board.received[0].days.length, 5);
  assert.deepEqual(
    board.received[0].days[0].events.map((e) => e.title),
    ['Standup', 'Lunch with Ada']
  );
  assert.ok(board.disconnected, 'must always release the link');
});

test('the clock and slot names arrive before any window', async () => {
  const board = new FakeBoard();
  await runSync({ ...base(board), slotNames: ['Family', 'Work'] });
  assert.deepEqual(board.config, {
    epochUtc: 1755820800,
    tzOffsetMin: 60,
    slotNames: ['Family', 'Work'],
  });
});

test('a board already holding every day gets no window at all', async () => {
  const board = new FakeBoard({
    digests: [{ slot: 0, from: { year: 2026, month: 8, day: 22 }, signatures: sigsFor(WEEK) }],
  });

  const res = await runSync(base(board));
  assert.equal(res.outcome, 'up-to-date');
  assert.equal(res.daysSent, 0);
  assert.equal(res.daysSkipped, 5);
  assert.equal(board.received.length, 0, 'no radio time spent on unchanged days');
});

test('only the day that actually changed is transmitted', async () => {
  const signatures = sigsFor(WEEK);
  signatures[3] = 0xdeadbeef; // board's copy of the 25th is stale
  const board = new FakeBoard({
    digests: [{ slot: 0, from: { year: 2026, month: 8, day: 22 }, signatures }],
  });

  const res = await runSync(base(board));
  assert.equal(res.outcome, 'synced');
  assert.equal(res.daysSent, 1);
  assert.deepEqual(board.received[0].from, { year: 2026, month: 8, day: 25 });
  assert.deepEqual(
    board.received[0].days[0].events.map((e) => e.title),
    ['Dinner']
  );
});

test('two slots are served over ONE connection, each against its own digest', async () => {
  // Slot 0 is current on the board; slot 1 has never been seen. One connect must
  // cover both - a second connect costs another advertise window we may not get.
  const board = new FakeBoard({
    digests: [{ slot: 0, from: { year: 2026, month: 8, day: 22 }, signatures: sigsFor(WEEK) }],
  });
  const res = await runSync({ ...base(board), slotNames: ['Family', 'Work'] });

  assert.equal(res.outcome, 'synced');
  assert.equal(board.received.length, 1, 'slot 0 was already current');
  assert.equal(board.received[0].slot, 1);
  assert.deepEqual(
    res.slots.map((s) => [s.slot, s.sent, s.reason]),
    [
      [0, 0, 'up-to-date'],
      [1, 5, 'no-digest'],
    ]
  );
});

test('a mid-session request is satisfied without waiting for the next wake', async () => {
  const board = new FakeBoard({
    requestAfterWindow: { slot: 0, from: { year: 2026, month: 9, day: 1 }, dayCount: 3 },
  });

  const res = await runSync(base(board));
  assert.equal(res.outcome, 'synced');
  assert.equal(res.daysRequested, 3);
  assert.equal(board.received.length, 2);
  assert.deepEqual(board.received[1].from, { year: 2026, month: 9, day: 1 });
});

test('a request names the slot it is for, and is answered on that slot', async () => {
  const board = new FakeBoard({
    requestAfterWindow: { slot: 1, from: { year: 2026, month: 9, day: 1 }, dayCount: 2 },
  });
  const res = await runSync(base(board));
  assert.equal(res.daysRequested, 2);
  assert.equal(board.received[1].slot, 1);
});

test('no board advertising is a clean outcome, not an error', async () => {
  const board = new FakeBoard({ present: false });
  const res = await runSync({ ...base(board), scanTimeoutMs: 20 });
  assert.equal(res.outcome, 'no-device');
  assert.equal(board.connected, false);
});

test('a known device id skips the scan entirely', async () => {
  const board = new FakeBoard({ present: false }); // would fail a scan
  const res = await runSync({ ...base(board), deviceId: 'AA:BB:CC' });
  assert.equal(res.outcome, 'synced');
  assert.equal(res.deviceId, 'AA:BB:CC');
});

/* The board is asleep ~99% of the time by design, so a refused connect is its
 * normal answer, not a fault. It must not reach the user as an error string -
 * "Operation was cancelled" on a device nobody has touched is a bug report about
 * a display that is working perfectly. */
test('a board that never answers the connect is asleep, not a failure', async () => {
  const board = new FakeBoard();
  board.connect = async () => {
    throw new Error('Operation was cancelled');
  };
  const res = await runSync({ ...base(board), deviceId: 'AA:BB:CC' });
  assert.equal(res.outcome, 'no-device');
  assert.equal(res.error, undefined);
});

test('a write failure mid-transfer still releases the link', async () => {
  const board = new FakeBoard();
  let n = 0;
  board.writeFrame = async () => {
    if (++n > 1) throw new Error('board went to sleep');
  };
  const res = await runSync(base(board));
  assert.equal(res.outcome, 'failed');
  assert.match(res.error ?? '', /went to sleep/);
  assert.ok(board.disconnected);
});

test('a multi-frame window reassembles on the board exactly as sent', async () => {
  // ~1.2KB: several frames, but inside the device's per-slot store.
  const many: Record<string, CalEvent[]> = {};
  for (let d = 22; d < 27; d++) {
    many[`2026-8-${d}`] = Array.from({ length: 10 }, (_, i) => ({
      startMin: i * 60,
      allDay: false,
      title: `Meeting ${i} on the ${d}th`,
    }));
  }
  const board = new FakeBoard();
  const res = await runSync({ ...base(board), reader: fixtureReader(many) });

  assert.equal(res.outcome, 'synced');
  assert.equal(board.received[0].days.length, 5);
  assert.equal(board.received[0].days[4].events.length, 10);
  assert.equal(board.received[0].days[4].events[9].title, 'Meeting 9 on the 26th');
});

test('a window too big for the board is trimmed, not rejected', async () => {
  /* Five packed days exceed the firmware's 2KB per-slot store. The board must get
   * a SHORTER window rather than a refusal - the days that did not fit are simply
   * sent by the next sync, whereas a rejection leaves them stale with nothing to
   * say so. This is the end-to-end version of plan.ts's trim. */
  const heavy: Record<string, CalEvent[]> = {};
  for (let d = 22; d < 27; d++) {
    heavy[`2026-8-${d}`] = Array.from({ length: 24 }, (_, i) => ({
      startMin: i * 55,
      allDay: false,
      title: `A meeting with a deliberately long title ${i}`,
    }));
  }
  const board = new FakeBoard();
  const res = await runSync({ ...base(board), reader: fixtureReader(heavy) });

  assert.equal(res.outcome, 'synced');
  assert.equal(board.received.length, 1);
  const sent = board.received[0].days.length;
  assert.ok(sent > 0 && sent < 5, `expected a partial window, got ${sent}`);
  assert.equal(res.daysSent, sent);
  assert.equal(res.daysSkipped, 5 - sent);
  // What DID go out starts at the front of the window, not the middle.
  assert.deepEqual(board.received[0].from, { year: 2026, month: 8, day: 22 });
});
