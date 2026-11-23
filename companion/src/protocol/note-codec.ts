/* Voice-note wire codec: NoteUp (0x06) and NoteDown (0x07) sub-messages.
 *
 * The exact mirror of src/data/note_wire.{h,cpp}. Offsets and limits are not free
 * parameters; a drift here shows up as a note that transfers but never decodes.
 * Pure bytes only - no BLE, no filesystem - so the layout stays testable under
 * bare `node --test`.
 *
 * Little-endian throughout. Byte 0 of a message is its sub-type; the opcode lives
 * in the 4-byte BLE frame header. See docs/project_notes/voice_notes.md 4.3. */

import { ProtocolError } from './codec.ts';
import { truncateUtf8 } from './signature.ts';

/* A separate constant from PROTOCOL_VERSION: the calendar link and the note link
 * are versioned independently, so bumping one must not invalidate the other. */
export const NOTE_WIRE_VERSION = 1;

/* NoteUp: device -> phone. */
export const NOTE_MANIFEST_BYTES = 24;
export const NOTE_CHUNK_HEADER_BYTES = 12;
export const NOTE_CHUNK_MAX_DATA = 1400;
export const NOTE_CHUNK_MAX_BYTES = NOTE_CHUNK_HEADER_BYTES + NOTE_CHUNK_MAX_DATA;

/* NoteDown: phone -> device. */
export const NOTE_GET_CHUNK_BYTES = 12;
export const NOTE_ACK_BYTES = 12;
export const NOTE_TRANSCRIPT_HEADER_BYTES = 8;
export const NOTE_TRANSCRIPT_MAX_TEXT = 160;
export const NOTE_TRANSCRIPT_MAX_BYTES =
  NOTE_TRANSCRIPT_HEADER_BYTES + NOTE_TRANSCRIPT_MAX_TEXT;

/* 36-byte .adp header plus the 80,000-byte payload ceiling. */
export const NOTE_MAX_TOTAL_BYTES = 36 + 80_000;
export const NOTE_MAX_DURATION_MS = 10_000;

/* Const objects rather than TS enums: enums emit runtime code, which both Node's
 * strip-only type stripping and Expo's Babel transform refuse. */
export const NoteUpType = {
  Manifest: 0x01,
  Chunk: 0x02,
} as const;
export type NoteUpType = (typeof NoteUpType)[keyof typeof NoteUpType];

export const NoteDownType = {
  GetChunk: 0x01,
  Ack: 0x02,
  Transcript: 0x03,
} as const;
export type NoteDownType = (typeof NoteDownType)[keyof typeof NoteDownType];

export const NoteTranscriptStatus = {
  Ok: 0,
  Empty: 1,
  AsrError: 2,
} as const;
export type NoteTranscriptStatus =
  (typeof NoteTranscriptStatus)[keyof typeof NoteTranscriptStatus];

export interface NoteManifest {
  pendingCount: number;
  noteId: number;
  totalBytes: number;
  durationMs: number;
  epochUtc: number;
  payloadCrc: number;
}

export interface NoteChunk {
  noteId: number;
  offset: number;
  data: Uint8Array;
}

export interface NoteGetChunk {
  noteId: number;
  offset: number;
  /** Defaults to NOTE_CHUNK_MAX_DATA on encode. */
  maxLen?: number;
}

export interface NoteAck {
  noteId: number;
  payloadCrc: number;
}

export interface NoteTranscript {
  noteId: number;
  status: NoteTranscriptStatus;
  text: string;
}

const decoder = new TextDecoder();

function viewOf(buf: Uint8Array): DataView {
  return new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
}

function need(buf: Uint8Array, bytes: number, what: string): void {
  if (buf.length < bytes) throw new ProtocolError(`${what} too short`);
}

function checkVersion(buf: Uint8Array, what: string): void {
  if (buf[1] !== NOTE_WIRE_VERSION) {
    throw new ProtocolError(`unknown ${what} version ${buf[1]}`);
  }
}

function checkType(buf: Uint8Array, type: number, what: string): void {
  if (buf[0] !== type) throw new ProtocolError(`not a ${what} (type ${buf[0]})`);
}

function u16(v: number, name: string): number {
  if (!Number.isInteger(v) || v < 0 || v > 0xffff) {
    throw new ProtocolError(`${name} ${v} is not a u16`);
  }
  return v;
}

function u32(v: number, name: string): number {
  if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) {
    throw new ProtocolError(`${name} ${v} is not a u32`);
  }
  return v;
}

/* -------------------------------------------------------------- NoteUp: RX */

export function decodeNoteManifest(buf: Uint8Array): NoteManifest {
  need(buf, NOTE_MANIFEST_BYTES, 'manifest');
  checkVersion(buf, 'manifest');
  checkType(buf, NoteUpType.Manifest, 'manifest');
  const view = viewOf(buf);

  const manifest: NoteManifest = {
    pendingCount: view.getUint16(2, true),
    noteId: view.getUint32(4, true),
    totalBytes: view.getUint32(8, true),
    durationMs: view.getUint32(12, true),
    epochUtc: view.getUint32(16, true),
    payloadCrc: view.getUint32(20, true),
  };

  /* The ranges are the firmware's own file limits. Anything outside them cannot
   * describe a stored note and would make the pull loop read past the file. */
  if (manifest.totalBytes > NOTE_MAX_TOTAL_BYTES) {
    throw new ProtocolError(`manifest totalBytes ${manifest.totalBytes} out of range`);
  }
  if (manifest.durationMs > NOTE_MAX_DURATION_MS) {
    throw new ProtocolError(`manifest durationMs ${manifest.durationMs} out of range`);
  }
  return manifest;
}

export function decodeNoteChunk(buf: Uint8Array): NoteChunk {
  need(buf, NOTE_CHUNK_HEADER_BYTES, 'chunk');
  checkVersion(buf, 'chunk');
  checkType(buf, NoteUpType.Chunk, 'chunk');
  const view = viewOf(buf);

  const dataLen = view.getUint16(2, true);
  if (dataLen > NOTE_CHUNK_MAX_DATA) {
    throw new ProtocolError(`chunk dataLen ${dataLen} exceeds ${NOTE_CHUNK_MAX_DATA}`);
  }
  if (buf.length < NOTE_CHUNK_HEADER_BYTES + dataLen) {
    throw new ProtocolError('chunk truncated');
  }

  const noteId = view.getUint32(4, true);
  const offset = view.getUint32(8, true);
  if (noteId === 0) throw new ProtocolError('chunk noteId is zero');
  if (offset + dataLen > NOTE_MAX_TOTAL_BYTES) {
    throw new ProtocolError(`chunk ${offset}+${dataLen} past end of file`);
  }

  return {
    noteId,
    offset,
    data: buf.subarray(NOTE_CHUNK_HEADER_BYTES, NOTE_CHUNK_HEADER_BYTES + dataLen),
  };
}

/* The firmware only encodes these two; the inverse exists so tests can prove the
 * layouts, and so a fake transport in note-sync tests can produce real packets. */

export function encodeNoteManifest(m: NoteManifest): Uint8Array {
  u16(m.pendingCount, 'pendingCount');
  u32(m.noteId, 'noteId');
  u32(m.totalBytes, 'totalBytes');
  u32(m.durationMs, 'durationMs');
  u32(m.epochUtc, 'epochUtc');
  u32(m.payloadCrc, 'payloadCrc');

  const buf = new Uint8Array(NOTE_MANIFEST_BYTES);
  const view = viewOf(buf);
  buf[0] = NoteUpType.Manifest;
  buf[1] = NOTE_WIRE_VERSION;
  view.setUint16(2, m.pendingCount, true);
  view.setUint32(4, m.noteId, true);
  view.setUint32(8, m.totalBytes, true);
  view.setUint32(12, m.durationMs, true);
  view.setUint32(16, m.epochUtc, true);
  view.setUint32(20, m.payloadCrc, true);
  return buf;
}

export function encodeNoteChunk(c: NoteChunk): Uint8Array {
  u32(c.noteId, 'noteId');
  u32(c.offset, 'offset');
  if (c.noteId === 0) throw new ProtocolError('chunk noteId is zero');
  if (c.data.length > NOTE_CHUNK_MAX_DATA) {
    throw new ProtocolError(`chunk data ${c.data.length} exceeds ${NOTE_CHUNK_MAX_DATA}`);
  }
  if (c.offset + c.data.length > NOTE_MAX_TOTAL_BYTES) {
    throw new ProtocolError(`chunk ${c.offset}+${c.data.length} past end of file`);
  }

  const buf = new Uint8Array(NOTE_CHUNK_HEADER_BYTES + c.data.length);
  const view = viewOf(buf);
  buf[0] = NoteUpType.Chunk;
  buf[1] = NOTE_WIRE_VERSION;
  view.setUint16(2, c.data.length, true);
  view.setUint32(4, c.noteId, true);
  view.setUint32(8, c.offset, true);
  buf.set(c.data, NOTE_CHUNK_HEADER_BYTES);
  return buf;
}

/* ------------------------------------------------------------ NoteDown: TX */

export function encodeNoteGetChunk(cmd: NoteGetChunk): Uint8Array {
  const maxLen = u16(cmd.maxLen ?? NOTE_CHUNK_MAX_DATA, 'maxLen');
  u32(cmd.noteId, 'noteId');
  u32(cmd.offset, 'offset');
  if (maxLen === 0 || maxLen > NOTE_CHUNK_MAX_DATA) {
    throw new ProtocolError(`maxLen ${maxLen} out of range`);
  }
  if (cmd.noteId === 0) throw new ProtocolError('getChunk noteId is zero');
  if (cmd.offset > NOTE_MAX_TOTAL_BYTES) {
    throw new ProtocolError(`getChunk offset ${cmd.offset} past end of file`);
  }

  const buf = new Uint8Array(NOTE_GET_CHUNK_BYTES);
  const view = viewOf(buf);
  buf[0] = NoteDownType.GetChunk;
  buf[1] = NOTE_WIRE_VERSION;
  view.setUint16(2, maxLen, true);
  view.setUint32(4, cmd.noteId, true);
  view.setUint32(8, cmd.offset, true);
  return buf;
}

export function encodeNoteAck(ack: NoteAck): Uint8Array {
  u32(ack.noteId, 'noteId');
  u32(ack.payloadCrc, 'payloadCrc');
  if (ack.noteId === 0) throw new ProtocolError('ack noteId is zero');

  const buf = new Uint8Array(NOTE_ACK_BYTES);
  const view = viewOf(buf);
  buf[0] = NoteDownType.Ack;
  buf[1] = NOTE_WIRE_VERSION;
  view.setUint16(2, 0, true); // reserved
  view.setUint32(4, ack.noteId, true);
  view.setUint32(8, ack.payloadCrc, true);
  return buf;
}

export function encodeNoteTranscript(t: NoteTranscript): Uint8Array {
  u32(t.noteId, 'noteId');
  if (t.noteId === 0) throw new ProtocolError('transcript noteId is zero');
  if (t.status < 0 || t.status > NoteTranscriptStatus.AsrError) {
    throw new ProtocolError(`transcript status ${t.status} out of range`);
  }

  /* Never split a multi-byte codepoint: a replacement glyph on the panel is the
   * best case, and the byte count would stop matching what was sent. */
  const text = truncateUtf8(t.text, NOTE_TRANSCRIPT_MAX_TEXT);
  const buf = new Uint8Array(NOTE_TRANSCRIPT_HEADER_BYTES + text.length);
  const view = viewOf(buf);
  buf[0] = NoteDownType.Transcript;
  buf[1] = NOTE_WIRE_VERSION;
  buf[2] = t.status;
  buf[3] = text.length;
  view.setUint32(4, t.noteId, true);
  buf.set(text, NOTE_TRANSCRIPT_HEADER_BYTES);
  return buf;
}

/* Firmware-side decoder, mirrored so round-trip tests exercise the same layout. */
export function decodeNoteTranscript(buf: Uint8Array): NoteTranscript {
  need(buf, NOTE_TRANSCRIPT_HEADER_BYTES, 'transcript');
  checkVersion(buf, 'transcript');
  checkType(buf, NoteDownType.Transcript, 'transcript');

  const status = buf[2];
  const textLen = buf[3];
  const view = viewOf(buf);
  const noteId = view.getUint32(4, true);
  if (status > NoteTranscriptStatus.AsrError) {
    throw new ProtocolError(`transcript status ${status} out of range`);
  }
  if (textLen > NOTE_TRANSCRIPT_MAX_TEXT) {
    throw new ProtocolError(`transcript textLen ${textLen} exceeds ${NOTE_TRANSCRIPT_MAX_TEXT}`);
  }
  if (buf.length < NOTE_TRANSCRIPT_HEADER_BYTES + textLen) {
    throw new ProtocolError('transcript truncated');
  }
  if (noteId === 0) throw new ProtocolError('transcript noteId is zero');

  return {
    noteId,
    status: status as NoteTranscriptStatus,
    text: decoder.decode(
      buf.subarray(NOTE_TRANSCRIPT_HEADER_BYTES, NOTE_TRANSCRIPT_HEADER_BYTES + textLen),
    ),
  };
}
