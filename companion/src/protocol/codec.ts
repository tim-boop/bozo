/* Binary codec for the four BLE messages. Little-endian throughout, because the
 * C6 is little-endian and can therefore read most of this with a plain memcpy
 * instead of byte-shuffling on the constrained side of the link.
 *
 * Both directions are implemented even though the phone only ever ENCODES
 * window/config and DECODES request/status - having the inverse of each lets the
 * tests round-trip every message, which is what actually catches layout drift
 * between this file and the firmware. */

import {
  ALL_DAY_START_MIN,
  MAX_DAYS_PER_WINDOW,
  MAX_EVENTS_PER_DAY,
  MAX_SLOTS,
  MAX_WINDOW_BYTES,
  PHONE_NAME_BYTES,
  PROTOCOL_VERSION,
  SLOT_NAME_BYTES,
  STATUS_BYTES,
  STATUS_HEAD_BYTES,
  STATUS_TAIL_BYTES,
  TITLE_BYTES,
} from './constants.ts';
import { crc16 } from './crc.ts';
import { eventListSignature, truncateUtf8 } from './signature.ts';
import { BoardState } from './types.ts';
import type {
  CalDay,
  DayWindow,
  DeviceDigest,
  DeviceConfig,
  DeviceStatus,
  WindowRequest,
} from './types.ts';

const decoder = new TextDecoder();

export class ProtocolError extends Error {}

/* ------------------------------------------------------------------ WINDOW */

/* WINDOW header: version, slot, dayCount, reserved, crc16, then the first date.
 * Ten bytes, chosen so the u16 crc lands 4-byte aligned and the DayRecord stream
 * starts at a fixed offset the firmware can memcpy from. */
export const WINDOW_HEADER = 10;

/** Byte length `encodeWindow` will produce - useful for budgeting frames. */
export function windowByteLength(win: DayWindow): number {
  let n = WINDOW_HEADER;
  for (const day of win.days) {
    n += 5; // eventCount + signature
    for (const ev of day.events) n += 4 + truncateUtf8(ev.title, TITLE_BYTES).length;
  }
  return n;
}

export function encodeWindow(win: DayWindow): Uint8Array {
  if (win.days.length > MAX_DAYS_PER_WINDOW) {
    throw new ProtocolError(`window has ${win.days.length} days, max ${MAX_DAYS_PER_WINDOW}`);
  }
  if (win.slot >= MAX_SLOTS) throw new ProtocolError(`slot ${win.slot} out of range`);
  const size = windowByteLength(win);
  if (size > MAX_WINDOW_BYTES) {
    // The firmware's per-slot store is a fixed array; it would reject this, and a
    // rejected window is a day left stale with no way to say so. planSync() trims
    // to fit, so reaching here means a caller bypassed it.
    throw new ProtocolError(`window is ${size} bytes, max ${MAX_WINDOW_BYTES}`);
  }

  const buf = new Uint8Array(size);
  const view = new DataView(buf.buffer);
  let o = 0;

  buf[o++] = PROTOCOL_VERSION;
  buf[o++] = win.slot;
  buf[o++] = win.days.length;
  buf[o++] = 0; // reserved
  const crcOffset = o;
  o += 2; // crc16 backfilled once the body exists
  const bodyStart = o;

  view.setInt16(o, win.from.year, true);
  o += 2;
  buf[o++] = win.from.month;
  buf[o++] = win.from.day;

  for (const day of win.days) {
    // Sort defensively: the firmware's current-event rule and the UI both assume
    // chronological order, and a phone calendar API is under no obligation to
    // hand events over sorted.
    const events = [...day.events]
      .sort((a, b) => a.startMin - b.startMin)
      .slice(0, MAX_EVENTS_PER_DAY);

    buf[o++] = events.length;
    // Recomputed here rather than trusting day.signature, so the value on the
    // wire always describes the bytes that follow it.
    view.setUint32(o, eventListSignature(events), true);
    o += 4;

    for (const ev of events) {
      view.setUint16(o, clampStartMin(ev.startMin), true);
      o += 2;
      const title = truncateUtf8(ev.title, TITLE_BYTES);
      buf[o++] = title.length;
      buf[o++] = ev.allDay ? 1 : 0; // flags: bit 0 = all_day
      buf.set(title, o);
      o += title.length;
    }
  }

  view.setUint16(crcOffset, crc16(buf.subarray(bodyStart)), true);
  return buf;
}

export function decodeWindow(buf: Uint8Array): DayWindow {
  if (buf.length < WINDOW_HEADER) throw new ProtocolError('window too short');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);

  const version = buf[0];
  if (version !== PROTOCOL_VERSION) {
    throw new ProtocolError(`unknown window version ${version}`);
  }
  const slot = buf[1];
  const dayCount = buf[2];
  const wantCrc = view.getUint16(4, true);
  if (crc16(buf.subarray(6)) !== wantCrc) throw new ProtocolError('window crc mismatch');

  let o = 6;
  const from = {
    year: view.getInt16(o, true),
    month: buf[o + 2],
    day: buf[o + 3],
  };
  o += 4;

  const days: CalDay[] = [];
  let cursor = from;
  for (let d = 0; d < dayCount; d++) {
    const eventCount = buf[o++];
    if (eventCount > MAX_EVENTS_PER_DAY) {
      throw new ProtocolError(`day ${d} has ${eventCount} events`);
    }
    const signature = view.getUint32(o, true);
    o += 4;

    const events = [];
    for (let e = 0; e < eventCount; e++) {
      const startMin = view.getUint16(o, true);
      o += 2;
      const len = buf[o++];
      const flags = buf[o++];
      if (flags & ~1) throw new ProtocolError(`day ${d} event ${e} has unknown flags`);
      events.push({
        startMin,
        allDay: (flags & 1) !== 0,
        title: decoder.decode(buf.subarray(o, o + len)),
      });
      o += len;
    }
    days.push({ date: cursor, events, signature });
    cursor = addDays(cursor, 1);
  }
  return { slot, from, days };
}

/* ----------------------------------------------------------------- REQUEST */

export function encodeRequest(req: WindowRequest): Uint8Array {
  const buf = new Uint8Array(8);
  const view = new DataView(buf.buffer);
  buf[0] = PROTOCOL_VERSION;
  buf[1] = req.slot;
  view.setInt16(2, req.from.year, true);
  buf[4] = req.from.month;
  buf[5] = req.from.day;
  buf[6] = req.dayCount;
  buf[7] = 0; // reserved
  return buf;
}

export function decodeRequest(buf: Uint8Array): WindowRequest {
  if (buf.length < 8) throw new ProtocolError('request too short');
  if (buf[0] !== PROTOCOL_VERSION) throw new ProtocolError(`unknown request version ${buf[0]}`);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return {
    slot: buf[1],
    from: { year: view.getInt16(2, true), month: buf[4], day: buf[5] },
    dayCount: buf[6],
  };
}

/* ------------------------------------------------------------------ STATUS */

const STATUS_USB = 0x01;
const STATUS_CHARGING = 0x02;
const STATUS_LOW = 0x04;

/* The board is the only real producer of STATUS; this exists so the decoder can be
 * tested against it. It always writes the current, tailed form. */
export function encodeStatus(s: DeviceStatus): Uint8Array {
  const buf = new Uint8Array(STATUS_BYTES);
  const view = new DataView(buf.buffer);
  buf[0] = PROTOCOL_VERSION;
  buf[1] = s.batteryPct;
  buf[2] =
    (s.onUsb ? STATUS_USB : 0) |
    (s.charging ? STATUS_CHARGING : 0) |
    (s.lowBattery ? STATUS_LOW : 0);
  buf[3] = s.calSlot;
  view.setUint32(4, s.lastSyncEpoch, true);
  buf[8] = s.fwMajor;
  buf[9] = s.fwMinor;
  buf[10] = s.state ?? BoardState.Interactive;
  view.setUint32(11, s.nextWakeEpoch ?? 0, true);
  buf[15] = s.fwPatch ?? 0;
  return buf;
}

export function decodeStatus(buf: Uint8Array): DeviceStatus {
  if (buf.length < STATUS_HEAD_BYTES) throw new ProtocolError('status too short');
  if (buf[0] !== PROTOCOL_VERSION) throw new ProtocolError(`unknown status version ${buf[0]}`);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return {
    batteryPct: buf[1],
    onUsb: (buf[2] & STATUS_USB) !== 0,
    charging: (buf[2] & STATUS_CHARGING) !== 0,
    lowBattery: (buf[2] & STATUS_LOW) !== 0,
    calSlot: buf[3],
    lastSyncEpoch: view.getUint32(4, true),
    fwMajor: buf[8],
    fwMinor: buf[9],
    /* Appended tails, no version bump (see kStatusHeadBytes in ble_wire.h). Read
     * each only when it is actually there, so a board on older firmware keeps
     * decoding as it always did instead of gaining garbage fields. */
    ...(buf.length >= STATUS_TAIL_BYTES
      ? { state: buf[10] as BoardState, nextWakeEpoch: view.getUint32(11, true) }
      : {}),
    ...(buf.length >= STATUS_BYTES ? { fwPatch: buf[15] } : {}),
  };
}

/* ------------------------------------------------------------------ CONFIG */

export function encodeConfig(cfg: DeviceConfig): Uint8Array {
  if (cfg.slotNames.length > MAX_SLOTS) {
    throw new ProtocolError(`${cfg.slotNames.length} slots, max ${MAX_SLOTS}`);
  }
  const names = cfg.slotNames.map((n) => truncateUtf8(n, SLOT_NAME_BYTES));
  // Appended after the slot names as a length-prefixed field, with NO version
  // bump: an old firmware simply never reads these trailing bytes, and this
  // file omits them entirely when cfg.phoneName is unset, so an old app's
  // messages are byte-for-byte unchanged.
  const phoneName = cfg.phoneName ? truncateUtf8(cfg.phoneName, PHONE_NAME_BYTES) : null;
  const tailLen = phoneName ? 1 + phoneName.length : 0;
  const buf = new Uint8Array(8 + names.reduce((n, x) => n + 1 + x.length, 0) + tailLen);
  const view = new DataView(buf.buffer);
  buf[0] = PROTOCOL_VERSION;
  view.setUint32(1, cfg.epochUtc, true);
  view.setInt16(5, cfg.tzOffsetMin, true);
  buf[7] = names.length;
  let o = 8;
  for (const n of names) {
    buf[o++] = n.length;
    buf.set(n, o);
    o += n.length;
  }
  if (phoneName) {
    buf[o++] = phoneName.length;
    buf.set(phoneName, o);
    o += phoneName.length;
  }
  return buf;
}

export function decodeConfig(buf: Uint8Array): DeviceConfig {
  if (buf.length < 8) throw new ProtocolError('config too short');
  if (buf[0] !== PROTOCOL_VERSION) throw new ProtocolError(`unknown config version ${buf[0]}`);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const slotCount = buf[7];
  const slotNames: string[] = [];
  let o = 8;
  for (let i = 0; i < slotCount; i++) {
    const len = buf[o++];
    slotNames.push(decoder.decode(buf.subarray(o, o + len)));
    o += len;
  }
  const cfg: DeviceConfig = {
    epochUtc: view.getUint32(1, true),
    tzOffsetMin: view.getInt16(5, true),
    slotNames,
  };
  // Trailing and optional - absent for an old app's message, in which case
  // cfg simply has no phoneName key (not an empty string), matching what a
  // caller that never set one would produce.
  if (o < buf.length) {
    const len = buf[o++];
    if (o + len <= buf.length) {
      const name = decoder.decode(buf.subarray(o, o + len));
      o += len;
      if (name.length > 0) cfg.phoneName = name;
    }
  }
  return cfg;
}

/* ------------------------------------------------------------------- dates */

/* Mirrors model::date_add_days. Uses UTC so it can never be shifted by the
 * phone's local timezone - these are calendar labels, not instants. */
export function addDays(d: { year: number; month: number; day: number }, delta: number) {
  const t = Date.UTC(d.year, d.month - 1, d.day) + delta * 86400000;
  const x = new Date(t);
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() };
}

function clampStartMin(m: number): number {
  if (!Number.isFinite(m) || m < 0) return ALL_DAY_START_MIN;
  return Math.min(Math.trunc(m), 1439);
}

/* ------------------------------------------------------------------ DIGEST */

/* Eight bytes of header, so the u32 signature array starts 4-byte aligned - the
 * firmware writes it with a plain memcpy off its own stored records. */
const DIGEST_HEADER = 8;

export function encodeDigest(d: DeviceDigest): Uint8Array {
  const buf = new Uint8Array(DIGEST_HEADER + d.signatures.length * 4);
  const view = new DataView(buf.buffer);
  buf[0] = PROTOCOL_VERSION;
  buf[1] = d.slot;
  buf[2] = d.signatures.length;
  buf[3] = 0; // reserved
  view.setInt16(4, d.from.year, true);
  buf[6] = d.from.month;
  buf[7] = d.from.day;
  d.signatures.forEach((sig, i) => view.setUint32(DIGEST_HEADER + i * 4, sig >>> 0, true));
  return buf;
}

export function decodeDigest(buf: Uint8Array): DeviceDigest {
  if (buf.length < DIGEST_HEADER) throw new ProtocolError('digest too short');
  if (buf[0] !== PROTOCOL_VERSION) throw new ProtocolError(`unknown digest version ${buf[0]}`);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = buf[2];
  if (buf.length < DIGEST_HEADER + count * 4) throw new ProtocolError('digest truncated');
  const signatures = Array.from({ length: count }, (_, i) =>
    view.getUint32(DIGEST_HEADER + i * 4, true)
  );
  return {
    slot: buf[1],
    from: { year: view.getInt16(4, true), month: buf[6], day: buf[7] },
    signatures,
  };
}
