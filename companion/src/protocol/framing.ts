/* Chunking, because a day-window is bigger than one ATT packet.
 *
 * The device side of this runs on a chip that must not allocate in steady state,
 * so the framing is deliberately dumb: fixed 4-byte header, fixed max payload,
 * strictly increasing sequence, explicit FIRST/LAST bits. A reassembler can then
 * be a single static buffer and three integers on the firmware side. */

import {
  FLAG_FIRST,
  FLAG_LAST,
  FRAME_HEADER,
  FRAME_PAYLOAD_MAX,
  Opcode,
} from './constants.ts';
import { ProtocolError } from './codec.ts';

export interface Frame {
  opcode: Opcode;
  flags: number;
  seq: number;
  payload: Uint8Array;
}

/* Split one encoded message into frames ready to write, in order.
 *
 * `payloadMax` exists because the negotiated ATT MTU is not always the 247 we ask
 * for, and a frame larger than (MTU - 3) is TRUNCATED by the OS rather than
 * refused - which arrives as a valid-looking frame with missing bytes and fails the
 * CRC on the far side. Short frames are harmless: both reassemblers concatenate
 * payloads and neither cares how long each one was. */
export function toFrames(
  opcode: Opcode,
  message: Uint8Array,
  payloadMax: number = FRAME_PAYLOAD_MAX,
): Uint8Array[] {
  const size = Math.max(1, Math.min(payloadMax, FRAME_PAYLOAD_MAX));
  const total = Math.max(1, Math.ceil(message.length / size));
  const frames: Uint8Array[] = [];
  for (let i = 0; i < total; i++) {
    const chunk = message.subarray(i * size, (i + 1) * size);
    const frame = new Uint8Array(FRAME_HEADER + chunk.length);
    frame[0] = opcode;
    frame[1] = (i === 0 ? FLAG_FIRST : 0) | (i === total - 1 ? FLAG_LAST : 0);
    frame[2] = i & 0xff;
    frame[3] = 0; // reserved; keeps the payload 4-byte aligned for the C6
    frame.set(chunk, FRAME_HEADER);
    frames.push(frame);
  }
  return frames;
}

export function parseFrame(buf: Uint8Array): Frame {
  if (buf.length < FRAME_HEADER) throw new ProtocolError('frame too short');
  return {
    opcode: buf[0] as Opcode,
    flags: buf[1],
    seq: buf[2],
    payload: buf.subarray(FRAME_HEADER),
  };
}

/* Accumulates frames into one message. Returns the message on LAST, else null.
 *
 * Any gap, duplicate or missing FIRST resets the whole transfer rather than
 * trying to patch it: a partial window is indistinguishable from a real one once
 * assembled, and the CRC is the only thing standing between a dropped frame and
 * a board wearing a corrupted day until its next wake. Resetting costs one
 * re-send; guessing costs hours of wrong pixels. */
export class Reassembler {
  private chunks: Uint8Array[] = [];
  private opcode: Opcode | null = null;
  private nextSeq = 0;

  reset() {
    this.chunks = [];
    this.opcode = null;
    this.nextSeq = 0;
  }

  push(raw: Uint8Array): { opcode: Opcode; message: Uint8Array } | null {
    const f = parseFrame(raw);

    if (f.flags & FLAG_FIRST) {
      this.reset();
      this.opcode = f.opcode;
    } else if (this.opcode === null) {
      return null; // mid-transfer frame with no FIRST seen - ignore, wait for a restart
    }

    if (f.opcode !== this.opcode || f.seq !== (this.nextSeq & 0xff)) {
      this.reset();
      throw new ProtocolError('frame out of sequence; transfer reset');
    }

    this.chunks.push(f.payload);
    this.nextSeq++;

    if (!(f.flags & FLAG_LAST)) return null;

    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const message = new Uint8Array(total);
    let o = 0;
    for (const c of this.chunks) {
      message.set(c, o);
      o += c.length;
    }
    const opcode = this.opcode!;
    this.reset();
    return { opcode, message };
  }
}
