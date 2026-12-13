/* One sync session, start to finish.
 *
 * Shape of the problem: the board advertises for a few seconds after a wake and
 * then deep-sleeps whether or not we finished. So this is written as a single
 * bounded pass with no retry loop - if we miss the window, the next wake is the
 * retry. Every wait is explicitly deadlined for the same reason the firmware
 * refuses to use a portMAX_DELAY lock (docs/project_notes/hazards.md): an
 * unbounded wait here would leave the app spinning the radio against a board
 * that stopped listening minutes ago.
 *
 * The session is per-DEVICE, not per-calendar: one connect covers both slots,
 * because a second connect costs another advertise window we may not get. */

import {
  CHAR_CONFIG,
  CHAR_DIGEST,
  CHAR_REQUEST,
  CHAR_STATUS,
  CHAR_WINDOW,
  MAX_DAYS_PER_WINDOW,
  Opcode,
} from '../protocol/constants.ts';
import {
  decodeDigest,
  decodeRequest,
  decodeStatus,
  encodeConfig,
  encodeWindow,
} from '../protocol/codec.ts';
import { Reassembler, toFrames } from '../protocol/framing.ts';
import { planSync } from '../protocol/plan.ts';
import { readWindow, type CalendarReader } from '../calendar/reader.ts';
import type { CalDate, DeviceDigest, DeviceStatus, WindowRequest } from '../protocol/types.ts';
import type { NoteSync } from './note-sync.ts';
import type { BleTransport, SyncLog, SyncResult } from './transport.ts';

export interface SyncOptions {
  transport: BleTransport;
  reader: CalendarReader;
  /** First day of the window we maintain; usually yesterday, so "prev" is warm. */
  from: CalDate;
  dayCount?: number;
  /** One name per slot; length is what tells the device how many slots exist. */
  slotNames: string[];
  /** This phone's own name; omitted to send none (see codec.ts encodeConfig). */
  phoneName?: string;
  /** Unix seconds + local offset, pushed to the device in place of NTP. */
  nowEpoch: number;
  tzOffsetMin: number;
  /** Pair with a known board directly; omit to scan for one. */
  deviceId?: string;
  scanTimeoutMs?: number;
  digestTimeoutMs?: number;
  /** How long to linger after the main write, catching REQUEST notifications. */
  lingerMs?: number;
  /** Pulls any notes the board offers on this same connection. */
  notes?: NoteSync;
  log?: SyncLog;
}

export async function runSync(opts: SyncOptions): Promise<SyncResult> {
  const {
    transport,
    reader,
    from,
    dayCount = MAX_DAYS_PER_WINDOW,
    slotNames,
    phoneName,
    nowEpoch,
    tzOffsetMin,
    deviceId,
    scanTimeoutMs = 8000,
    digestTimeoutMs = 3000,
    lingerMs = 1500,
    notes,
    log = () => {},
  } = opts;

  const result: SyncResult = {
    outcome: 'failed',
    daysSent: 0,
    daysSkipped: 0,
    daysRequested: 0,
    slots: [],
    status: null,
  };

  /* A known device is connected to directly. Scanning first would be tidier but
   * costs the seconds the board may not have left, and a board that is awake and
   * bonded is reachable by address without ever advertising to us. */
  let id = deviceId ?? null;
  if (!id) {
    const found = await transport.scan(scanTimeoutMs);
    if (!found) {
      log('no calendar advertising');
      return { ...result, outcome: 'no-device' };
    }
    log(`found ${found.name ?? found.id} (${found.rssi ?? '?'} dBm)`);
    id = found.id;
    result.deviceName = found.name;
  }
  result.deviceId = id;

  let unsubscribe: (() => void) | null = null;
  /* Did we ever get as far as talking to it? This is what separates "the board is
   * asleep" from "something is broken", and it has to be a fact rather than a
   * guess at an error string: a board that is not awake refuses the connect with
   * whatever the platform feels like saying ("Operation was cancelled", a GATT
   * 133, a timeout), and reporting any of that to the user is reporting the normal
   * state of a device that is deliberately asleep ~99% of the time. */
  let reached = false;
  try {
    await transport.connect(id);
    reached = true;

    const inbox = new Inbox(log, notes);
    unsubscribe = await transport.subscribe((char, value) => inbox.accept(char, value));

    /* Config first: it carries the clock. A board that woke with a cold RTC is
     * showing the wrong day right now, and that is worth fixing even if the
     * window transfer later fails. It is also the write that triggers bonding,
     * so paying for the pairing handshake here keeps it off the big transfer. */
    await write(
      transport,
      CHAR_CONFIG,
      Opcode.Config,
      encodeConfig({ epochUtc: nowEpoch, tzOffsetMin, slotNames, phoneName })
    );

    // One digest per slot. Waiting for ALL of them, but bounded: a board that
    // only ever answers for slot 0 must not cost us the whole window.
    await inbox.waitForDigests(slotNames.length, digestTimeoutMs);

    for (let slot = 0; slot < slotNames.length; slot++) {
      const digest = inbox.digestFor(slot);
      if (!digest) log(`slot ${slot}: no digest offered; treating it as empty`);

      const local = await readWindow(reader, slot, from, dayCount);
      const plan = planSync(local, digest);
      result.slots.push({
        slot,
        sent: plan.window?.days.length ?? 0,
        skipped: plan.skipped,
        reason: plan.reason,
      });
      result.daysSkipped += plan.skipped;

      if (!plan.window) {
        log(`slot ${slot}: up to date - ${plan.skipped} day(s) already match`);
        continue;
      }

      log(
        `slot ${slot}: sending ${plan.window.days.length} day(s) (${plan.reason}), skipping ${plan.skipped}`
      );
      await write(transport, CHAR_WINDOW, Opcode.Window, encodeWindow(plan.window));
      result.daysSent += plan.window.days.length;
    }

    /* Linger briefly: if the user paged past the window while we were connected,
     * the board notifies REQUEST and we can satisfy it in this same session
     * rather than making it wait for the next wake. */
    for (const req of await inbox.drainRequests(lingerMs)) {
      const span = Math.min(req.dayCount, MAX_DAYS_PER_WINDOW);
      log(`board asked slot ${req.slot} for ${span} day(s) from ${fmt(req.from)}`);
      const win = await readWindow(reader, req.slot, req.from, span);
      const plan = planSync(win, null); // it asked; do not second-guess with a digest
      if (!plan.window) continue;
      await write(transport, CHAR_WINDOW, Opcode.Window, encodeWindow(plan.window));
      result.daysRequested += plan.window.days.length;
    }

    /* Notes share this connection and often start arriving during the linger
     * above. Finish them before disconnecting, or a chunk in flight is lost and
     * the board keeps the note for the next wake. */
    await notes?.settle();

    result.status = inbox.status;
    await transport.disconnect();
    const idle = result.daysSent === 0 && result.daysRequested === 0;
    return { ...result, outcome: idle ? 'up-to-date' : 'synced' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      await transport.disconnect();
    } catch {
      // Already gone - the board very likely just deep-slept underneath us.
    }
    if (!reached) {
      // Never answered. Not a fault: it advertises for seconds after a wake and
      // sleeps again, so this is the usual reply from a board nobody has touched.
      log(`no answer from the board (${message})`);
      return { ...result, outcome: 'no-device' };
    }
    log(`sync failed: ${message}`);
    return { ...result, outcome: 'failed', error: message };
  } finally {
    unsubscribe?.();
  }
}

async function write(
  transport: BleTransport,
  char: string,
  opcode: Opcode,
  message: Uint8Array
): Promise<void> {
  for (const frame of toFrames(opcode, message, transport.frameLimit?.())) {
    await transport.writeFrame(char, frame);
  }
}

/* Collects notifications, reassembling each characteristic independently - the
 * board may interleave a STATUS with a multi-frame DIGEST. */
class Inbox {
  private rx = new Map<string, Reassembler>();
  private digests = new Map<number, DeviceDigest>();
  private requests: WindowRequest[] = [];
  status: DeviceStatus | null = null;
  private log: SyncLog;
  private notes?: NoteSync;

  constructor(log: SyncLog, notes?: NoteSync) {
    this.log = log;
    this.notes = notes;
  }

  accept(char: string, value: Uint8Array) {
    this.notes?.handleNotification(char, value);

    let asm = this.rx.get(char);
    if (!asm) this.rx.set(char, (asm = new Reassembler()));

    let done;
    try {
      done = asm.push(value);
    } catch (err) {
      this.log(`dropped a frame on ${char}: ${(err as Error).message}`);
      return;
    }
    if (!done) return;

    try {
      if (char === CHAR_DIGEST) {
        const d = decodeDigest(done.message);
        this.digests.set(d.slot, d);
      } else if (char === CHAR_REQUEST) {
        this.requests.push(decodeRequest(done.message));
      } else if (char === CHAR_STATUS) {
        this.status = decodeStatus(done.message);
      }
    } catch (err) {
      this.log(`undecodable message on ${char}: ${(err as Error).message}`);
    }
  }

  digestFor(slot: number) {
    return this.digests.get(slot) ?? null;
  }

  async waitForDigests(want: number, timeoutMs: number) {
    await until(() => this.digests.size >= want, timeoutMs);
    return this.digests.size;
  }

  async drainRequests(windowMs: number) {
    await sleep(windowMs);
    const out = this.requests;
    this.requests = [];
    return out;
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* Poll a predicate up to a deadline. Polling rather than an event promise keeps
 * this transport-agnostic, and 25ms is far below BLE's own latency floor. */
async function until(pred: () => boolean, timeoutMs: number, stepMs = 25) {
  const deadline = Date.now() + timeoutMs;
  while (!pred() && Date.now() < deadline) await sleep(stepMs);
  return pred();
}

const fmt = (d: CalDate) =>
  `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
