/* The note path against a fake board. Proves the chunk assembly, CRC gate, ACK
 * and transcript reply without a phone, a microphone or a charged board. */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CHAR_CONFIG,
  CHAR_NOTE_DOWN,
  CHAR_NOTE_UP,
  CHAR_WINDOW,
  Opcode,
} from '../protocol/constants.ts';
import {
  NoteDownType,
  NoteTranscriptStatus,
  decodeNoteTranscript,
  encodeNoteChunk,
  encodeNoteManifest,
} from '../protocol/note-codec.ts';
import type { NoteTranscript } from '../protocol/note-codec.ts';
import { crc32 } from '../protocol/adpcm.ts';
import { decodeWindow } from '../protocol/codec.ts';
import { Reassembler, toFrames } from '../protocol/framing.ts';
import { fixtureReader } from '../calendar/reader.ts';
import { StubAsrEngine } from '../notes/asr/stub.ts';
import type { VoiceNote } from '../notes/types.ts';
import { NotePuller, type NoteSink } from './note-sync.ts';
import { runSync } from './sync.ts';
import type { BleTransport, NotifyHandler } from './transport.ts';
import type { DayWindow } from '../protocol/types.ts';

const NOTE_ID = 7;
const EPOCH = 1_700_000_000;

/* A syntactically valid .adp: real header fields and a CRC over the payload. The
 * decoder only cares that the bytes and the header agree; nobody hears this. */
function adpFile(sampleCount = 4000, durationMs = 2500, epoch = EPOCH): Uint8Array {
  const payloadLen = Math.ceil(sampleCount / 2);
  const buf = new Uint8Array(36 + payloadLen);
  const view = new DataView(buf.buffer);

  view.setUint32(0, 0x4f5a4f42, true); // "BOZO"
  buf[4] = 1; // version
  buf[5] = 1; // IMA ADPCM
  buf[6] = 1; // mono
  view.setUint16(8, 16_000, true);
  view.setUint32(12, sampleCount, true);
  view.setUint32(16, payloadLen, true);
  view.setUint32(20, durationMs, true);
  view.setUint32(24, epoch, true);
  view.setInt16(32, 0, true); // initial predictor
  buf[34] = 0; // initial step index
  for (let i = 0; i < payloadLen; i++) buf[36 + i] = (i * 37) & 0xff;
  view.setUint32(28, crc32(buf.subarray(36)), true);
  return buf;
}

class MemorySink implements NoteSink {
  wavs = new Map<string, Uint8Array>();
  notes = new Map<string, VoiceNote>();
  saved = 0;

  async writeWav(id: string, bytes: Uint8Array): Promise<string> {
    this.wavs.set(id, bytes);
    return `file:///notes/${id}.wav`;
  }

  async saveNote(note: VoiceNote): Promise<void> {
    this.notes.set(note.id, { ...note });
    this.saved++;
  }

  async updateNote(id: string, patch: Partial<VoiceNote>): Promise<void> {
    const note = this.notes.get(id);
    if (note) this.notes.set(id, { ...note, ...patch, id });
  }
}

/* Serves one stored note, and enough of the calendar path to prove the two do
 * not interfere. Mirrors note_link.cpp: a manifest, chunks on request, deletion
 * only on a CRC-matching ACK. */
class FakeBoard implements BleTransport {
  file: Uint8Array;
  dropFirstChunk = false;
  reads: { noteId: number; offset: number; maxLen: number }[] = [];
  acks: { noteId: number; payloadCrc: number }[] = [];
  transcripts: NoteTranscript[] = [];
  windows: DayWindow[] = [];
  connected = false;

  private handler: NotifyHandler | null = null;
  private rx = new Map<string, Reassembler>();

  constructor(file: Uint8Array) {
    this.file = file;
  }

  async scan() {
    return { id: 'AA:BB:CC', name: 'bozo', rssi: -54 };
  }

  async connect() {
    this.connected = true;
  }

  async subscribe(handler: NotifyHandler) {
    this.handler = handler;
    setTimeout(() => this.announce(), 5);
    return () => {
      this.handler = null;
    };
  }

  async writeFrame(char: string, frame: Uint8Array) {
    let asm = this.rx.get(char);
    if (!asm) this.rx.set(char, (asm = new Reassembler()));
    const done = asm.push(frame);
    if (!done) return;

    if (char === CHAR_WINDOW) {
      this.windows.push(decodeWindow(done.message));
    } else if (char === CHAR_NOTE_DOWN) {
      this.handleDown(done.message);
    } else if (char === CHAR_CONFIG) {
      // The calendar assertions do not need the body.
    }
  }

  async disconnect() {
    this.connected = false;
  }

  announce() {
    const view = new DataView(this.file.buffer, this.file.byteOffset, this.file.byteLength);
    this.emit(
      encodeNoteManifest({
        pendingCount: 1,
        noteId: NOTE_ID,
        totalBytes: this.file.length,
        durationMs: view.getUint32(20, true),
        epochUtc: view.getUint32(24, true),
        payloadCrc: view.getUint32(28, true),
      })
    );
  }

  private handleDown(msg: Uint8Array) {
    const view = new DataView(msg.buffer, msg.byteOffset, msg.byteLength);
    if (msg[0] === NoteDownType.GetChunk) {
      const maxLen = view.getUint16(2, true);
      const noteId = view.getUint32(4, true);
      const offset = view.getUint32(8, true);
      this.reads.push({ noteId, offset, maxLen });

      if (this.dropFirstChunk && this.reads.length === 1) return;

      const data = this.file.subarray(offset, Math.min(this.file.length, offset + maxLen));
      setTimeout(() => this.emit(encodeNoteChunk({ noteId, offset, data })), 0);
    } else if (msg[0] === NoteDownType.Ack) {
      this.acks.push({ noteId: view.getUint32(4, true), payloadCrc: view.getUint32(8, true) });
    } else if (msg[0] === NoteDownType.Transcript) {
      this.transcripts.push(decodeNoteTranscript(msg));
    }
  }

  private emit(message: Uint8Array) {
    for (const frame of toFrames(Opcode.NoteUp, message, 200)) {
      this.handler?.(CHAR_NOTE_UP, frame);
    }
  }
}

async function pull(board: FakeBoard, sink: MemorySink, timeout = 80) {
  const notes = new NotePuller({
    transport: board,
    asr: new StubAsrEngine(),
    sink,
    chunkTimeoutMs: timeout,
  });
  await board.subscribe((char, value) => notes.handleNotification(char, value));
  board.announce();
  await notes.settle(3000);
  return notes;
}

test('a note is pulled in chunks, CRC-checked, ACKed and transcribed', async () => {
  const board = new FakeBoard(adpFile());
  const sink = new MemorySink();
  await pull(board, sink);

  assert.deepEqual(
    board.reads.map((r) => [r.offset, r.maxLen]),
    [
      [0, 1400],
      [1400, 636],
    ]
  );
  assert.equal(board.acks.length, 1);
  assert.equal(board.acks[0].noteId, NOTE_ID);
  assert.equal(board.acks[0].payloadCrc, new DataView(board.file.buffer).getUint32(28, true));

  const id = `${EPOCH}-${NOTE_ID}`;
  const wav = sink.wavs.get(id);
  assert.ok(wav, 'the decoded wav is written before the ACK');
  assert.equal(wav.length, 44 + 4000 * 2);

  const note = sink.notes.get(id);
  assert.ok(note);
  assert.equal(note.status, 'ready');
  assert.equal(note.durationMs, 2500);
  assert.equal(note.transcript, 'Captured voice note (2.5s) — ASR stub ok');

  assert.equal(board.transcripts.length, 1);
  assert.equal(board.transcripts[0].status, NoteTranscriptStatus.Ok);
  assert.equal(board.transcripts[0].text, note.transcript);
});

test('a lost chunk is requested once more, not abandoned', async () => {
  const board = new FakeBoard(adpFile());
  board.dropFirstChunk = true;
  const sink = new MemorySink();
  await pull(board, sink, 40);

  assert.equal(board.reads.length, 3, 'offset 0 twice, then offset 1400');
  assert.deepEqual(
    board.reads.map((r) => r.offset),
    [0, 0, 1400]
  );
  assert.equal(board.acks.length, 1);
  assert.ok(sink.saved > 0);
});

test('a corrupt payload is never ACKed or saved', async () => {
  const file = adpFile();
  file[40] ^= 0xff; // payload differs from the header's CRC
  const board = new FakeBoard(file);
  const sink = new MemorySink();
  await pull(board, sink);

  assert.equal(board.acks.length, 0, 'the board keeps its only copy');
  assert.equal(board.transcripts.length, 0);
  assert.equal(sink.saved, 0);
  assert.equal(sink.wavs.size, 0);
});

test('a note pulled during a calendar sync does not disturb the calendar', async () => {
  const board = new FakeBoard(adpFile(800, 800, EPOCH));
  const sink = new MemorySink();
  const notes = new NotePuller({
    transport: board,
    asr: new StubAsrEngine(),
    sink,
    chunkTimeoutMs: 80,
  });

  const result = await runSync({
    transport: board,
    reader: fixtureReader({
      '2026-8-22': [{ startMin: 540, allDay: false, title: 'Standup' }],
    }),
    from: { year: 2026, month: 8, day: 22 },
    dayCount: 3,
    slotNames: ['Family'],
    nowEpoch: 1_755_820_800,
    tzOffsetMin: 0,
    digestTimeoutMs: 60,
    lingerMs: 60,
    notes,
  });

  assert.equal(result.outcome, 'synced');
  assert.equal(result.daysSent, 3);
  assert.equal(board.windows.length, 1, 'the calendar window still went out');
  assert.deepEqual(board.windows[0].from, { year: 2026, month: 8, day: 22 });

  assert.equal(board.acks.length, 1, 'the note was still pulled');
  assert.equal(board.transcripts.length, 1);
  assert.equal(sink.saved, 1);
});
