/* Runs with zero dependencies: `node --test src/protocol/`
 * (Node >= 23 strips the TS types natively.) */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Opcode } from './constants.ts';
import {
  NOTE_ACK_BYTES,
  NOTE_CHUNK_HEADER_BYTES,
  NOTE_CHUNK_MAX_BYTES,
  NOTE_CHUNK_MAX_DATA,
  NOTE_GET_CHUNK_BYTES,
  NOTE_MANIFEST_BYTES,
  NOTE_TRANSCRIPT_HEADER_BYTES,
  NOTE_TRANSCRIPT_MAX_BYTES,
  NOTE_TRANSCRIPT_MAX_TEXT,
  NoteDownType,
  NoteTranscriptStatus,
  NoteUpType,
  decodeNoteChunk,
  decodeNoteManifest,
  decodeNoteTranscript,
  encodeNoteAck,
  encodeNoteChunk,
  encodeNoteGetChunk,
  encodeNoteManifest,
  encodeNoteTranscript,
} from './note-codec.ts';
import type { NoteManifest } from './note-codec.ts';
import { ProtocolError } from './codec.ts';

const manifest: NoteManifest = {
  pendingCount: 3,
  noteId: 0x01020304,
  totalBytes: 8036,
  durationMs: 3000,
  epochUtc: 1_700_000_000,
  payloadCrc: 0xdeadbeef,
};

test('opcodes extend the existing enum without renumbering', () => {
  assert.equal(Opcode.Digest, 0x05);
  assert.equal(Opcode.NoteUp, 0x06);
  assert.equal(Opcode.NoteDown, 0x07);
});

test('manifest is exactly 24 bytes at the spec offsets', () => {
  const buf = encodeNoteManifest(manifest);
  assert.equal(buf.length, NOTE_MANIFEST_BYTES);
  assert.deepEqual(
    [...buf.subarray(0, 8)],
    [
      NoteUpType.Manifest,
      1,
      3,
      0, // pendingCount = 3
      0x04,
      0x03,
      0x02,
      0x01, // noteId = 0x01020304, little-endian
    ]
  );
  const view = new DataView(buf.buffer);
  assert.equal(view.getUint32(8, true), 8036);
  assert.equal(view.getUint32(12, true), 3000);
  assert.equal(view.getUint32(16, true), 1_700_000_000);
  assert.equal(view.getUint32(20, true), 0xdeadbeef);
});

test('manifest round-trips', () => {
  assert.deepEqual(decodeNoteManifest(encodeNoteManifest(manifest)), manifest);
});

test('an empty manifest (noteId 0) still parses', () => {
  const empty: NoteManifest = {
    pendingCount: 0,
    noteId: 0,
    totalBytes: 0,
    durationMs: 0,
    epochUtc: 0,
    payloadCrc: 0,
  };
  assert.deepEqual(decodeNoteManifest(encodeNoteManifest(empty)), empty);
});

test('manifest rejects short, mistyped, wrong-version and out-of-range messages', () => {
  const good = encodeNoteManifest(manifest);
  assert.throws(() => decodeNoteManifest(good.subarray(0, 23)), ProtocolError);

  const wrongType = good.slice();
  wrongType[0] = NoteUpType.Chunk;
  assert.throws(() => decodeNoteManifest(wrongType), /not a manifest/);

  const wrongVersion = good.slice();
  wrongVersion[1] = 2;
  assert.throws(() => decodeNoteManifest(wrongVersion), /version 2/);

  const hugeTotal = good.slice();
  new DataView(hugeTotal.buffer).setUint32(8, 80_037, true);
  assert.throws(() => decodeNoteManifest(hugeTotal), /totalBytes/);

  const hugeDuration = good.slice();
  new DataView(hugeDuration.buffer).setUint32(12, 10_001, true);
  assert.throws(() => decodeNoteManifest(hugeDuration), /durationMs/);
});

test('chunk carries the low-nibble-first payload and its header', () => {
  const data = Uint8Array.from({ length: NOTE_CHUNK_MAX_DATA }, (_, i) => i & 0xff);
  const buf = encodeNoteChunk({ noteId: 7, offset: 36, data });

  assert.equal(buf.length, NOTE_CHUNK_MAX_BYTES);
  assert.equal(buf[0], NoteUpType.Chunk);
  assert.equal(buf[1], 1);
  const view = new DataView(buf.buffer);
  assert.equal(view.getUint16(2, true), NOTE_CHUNK_MAX_DATA);
  assert.equal(view.getUint32(4, true), 7);
  assert.equal(view.getUint32(8, true), 36);
  assert.deepEqual(buf.subarray(NOTE_CHUNK_HEADER_BYTES), data);

  const out = decodeNoteChunk(buf);
  assert.equal(out.noteId, 7);
  assert.equal(out.offset, 36);
  assert.deepEqual(out.data, data);
});

test('a short final chunk round-trips', () => {
  const data = Uint8Array.from([1, 2, 3, 4, 5]);
  assert.deepEqual(decodeNoteChunk(encodeNoteChunk({ noteId: 1, offset: 0, data })).data, data);
});

test('chunk rejects short, mistyped, oversized and truncated messages', () => {
  const data = Uint8Array.from([1, 2, 3]);
  const good = encodeNoteChunk({ noteId: 1, offset: 0, data });
  assert.throws(() => decodeNoteChunk(good.subarray(0, 11)), ProtocolError);

  const wrongType = good.slice();
  wrongType[0] = NoteUpType.Manifest;
  assert.throws(() => decodeNoteChunk(wrongType), /not a chunk/);

  const wrongVersion = good.slice();
  wrongVersion[1] = 0;
  assert.throws(() => decodeNoteChunk(wrongVersion), /version 0/);

  const oversized = good.slice();
  new DataView(oversized.buffer).setUint16(2, NOTE_CHUNK_MAX_DATA + 1, true);
  assert.throws(() => decodeNoteChunk(oversized), /dataLen/);

  const truncated = good.slice(0, good.length - 1);
  assert.throws(() => decodeNoteChunk(truncated), /truncated/);

  const zeroId = good.slice();
  new DataView(zeroId.buffer).setUint32(4, 0, true);
  assert.throws(() => decodeNoteChunk(zeroId), /noteId is zero/);
});

test('GET_CHUNK is exactly 12 bytes and defaults maxLen to 1400', () => {
  const buf = encodeNoteGetChunk({ noteId: 9, offset: 1400 });
  assert.equal(buf.length, NOTE_GET_CHUNK_BYTES);
  assert.deepEqual(
    [...buf],
    [
      NoteDownType.GetChunk,
      1,
      0x78,
      0x05, // maxLen = 1400
      9,
      0,
      0,
      0,
      0x78,
      0x05,
      0,
      0, // offset = 1400
    ]
  );
});

test('GET_CHUNK rejects impossible lengths', () => {
  assert.throws(() => encodeNoteGetChunk({ noteId: 1, offset: 0, maxLen: 0 }), /maxLen/);
  assert.throws(
    () => encodeNoteGetChunk({ noteId: 1, offset: 0, maxLen: NOTE_CHUNK_MAX_DATA + 1 }),
    /maxLen/
  );
  assert.throws(() => encodeNoteGetChunk({ noteId: 0, offset: 0 }), /noteId/);
  assert.throws(() => encodeNoteGetChunk({ noteId: 1, offset: 80_037 }), /offset/);
});

test('ACK is exactly 12 bytes with a zeroed reserved field', () => {
  const buf = encodeNoteAck({ noteId: 0x0a0b0c0d, payloadCrc: 0x11223344 });
  assert.equal(buf.length, NOTE_ACK_BYTES);
  assert.deepEqual(
    [...buf],
    [NoteDownType.Ack, 1, 0, 0, 0x0d, 0x0c, 0x0b, 0x0a, 0x44, 0x33, 0x22, 0x11]
  );
});

test('ACK rejects a zero note id', () => {
  assert.throws(() => encodeNoteAck({ noteId: 0, payloadCrc: 1 }), /noteId/);
});

test('transcript is 8-byte header plus UTF-8 text', () => {
  const buf = encodeNoteTranscript({
    noteId: 42,
    status: NoteTranscriptStatus.Ok,
    text: 'buy milk',
  });
  assert.equal(buf.length, NOTE_TRANSCRIPT_HEADER_BYTES + 8);
  assert.equal(buf[0], NoteDownType.Transcript);
  assert.equal(buf[1], 1);
  assert.equal(buf[2], NoteTranscriptStatus.Ok);
  assert.equal(buf[3], 8);
  assert.equal(new DataView(buf.buffer).getUint32(4, true), 42);
  assert.equal(new TextDecoder().decode(buf.subarray(8)), 'buy milk');

  assert.deepEqual(decodeNoteTranscript(buf), {
    noteId: 42,
    status: NoteTranscriptStatus.Ok,
    text: 'buy milk',
  });
});

test('transcript truncates to 160 bytes without splitting a codepoint', () => {
  const ascii = encodeNoteTranscript({
    noteId: 1,
    status: NoteTranscriptStatus.Ok,
    text: 'a'.repeat(161),
  });
  assert.equal(ascii[3], NOTE_TRANSCRIPT_MAX_TEXT);
  assert.equal(ascii.length, NOTE_TRANSCRIPT_HEADER_BYTES + NOTE_TRANSCRIPT_MAX_TEXT);
  assert.equal(decodeNoteTranscript(ascii).text.length, 160);

  // 159 ASCII + 2-byte é = 161 bytes; the é is dropped whole.
  const twoByte = encodeNoteTranscript({
    noteId: 1,
    status: NoteTranscriptStatus.Empty,
    text: `${'a'.repeat(159)}é`,
  });
  assert.equal(twoByte[3], 159);
  assert.equal(decodeNoteTranscript(twoByte).text, 'a'.repeat(159));

  // 158 ASCII + é = exactly 160 bytes and must fit.
  const exact = encodeNoteTranscript({
    noteId: 1,
    status: NoteTranscriptStatus.AsrError,
    text: `${'a'.repeat(158)}é`,
  });
  assert.equal(exact[3], 160);

  // 156 ASCII + 4-byte emoji = 160 exactly.
  const emojiExact = encodeNoteTranscript({
    noteId: 1,
    status: NoteTranscriptStatus.Ok,
    text: `${'a'.repeat(156)}😀`,
  });
  assert.equal(emojiExact[3], 160);
  assert.equal(decodeNoteTranscript(emojiExact).text, `${'a'.repeat(156)}😀`);

  // 158 ASCII + emoji = 162 bytes; the emoji is dropped whole.
  const emojiDropped = encodeNoteTranscript({
    noteId: 1,
    status: NoteTranscriptStatus.Ok,
    text: `${'a'.repeat(158)}😀`,
  });
  assert.equal(emojiDropped[3], 158);
});

test('transcript decoder rejects malformed messages', () => {
  const good = encodeNoteTranscript({
    noteId: 1,
    status: NoteTranscriptStatus.Ok,
    text: 'hello',
  });
  assert.throws(() => decodeNoteTranscript(good.subarray(0, 7)), ProtocolError);

  const wrongType = good.slice();
  wrongType[0] = NoteDownType.Ack;
  assert.throws(() => decodeNoteTranscript(wrongType), /not a transcript/);

  const wrongVersion = good.slice();
  wrongVersion[1] = 9;
  assert.throws(() => decodeNoteTranscript(wrongVersion), /version 9/);

  const badStatus = good.slice();
  badStatus[2] = 3;
  assert.throws(() => decodeNoteTranscript(badStatus), /status 3/);

  const longText = good.slice();
  longText[3] = NOTE_TRANSCRIPT_MAX_TEXT + 1;
  assert.throws(() => decodeNoteTranscript(longText), /textLen/);

  const truncated = good.slice(0, good.length - 1);
  truncated[3] = 6;
  assert.throws(() => decodeNoteTranscript(truncated), /truncated/);

  const zeroId = good.slice();
  new DataView(zeroId.buffer).setUint32(4, 0, true);
  assert.throws(() => decodeNoteTranscript(zeroId), /noteId is zero/);
});

test('transcript encoder rejects out-of-range status and zero note id', () => {
  assert.throws(
    () =>
      encodeNoteTranscript({
        noteId: 1,
        status: 3 as NoteTranscriptStatus,
        text: 'x',
      }),
    /status/
  );
  assert.throws(
    () =>
      encodeNoteTranscript({
        noteId: 0,
        status: NoteTranscriptStatus.Ok,
        text: 'x',
      }),
    /noteId/
  );
});

test('the wire limits match the firmware constants', () => {
  assert.equal(NOTE_MANIFEST_BYTES, 24);
  assert.equal(NOTE_CHUNK_HEADER_BYTES, 12);
  assert.equal(NOTE_CHUNK_MAX_BYTES, 1412);
  assert.equal(NOTE_GET_CHUNK_BYTES, 12);
  assert.equal(NOTE_ACK_BYTES, 12);
  assert.equal(NOTE_TRANSCRIPT_MAX_BYTES, 168);
});
