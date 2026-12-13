/* Pulls voice notes off the board and sends their transcripts back. No storage,
 * filesystem or ASR imports: sync.ts runs under bare `node --test`, so the host
 * supplies those seams. */

import { CHAR_NOTE_DOWN, CHAR_NOTE_UP, Opcode } from '../protocol/constants.ts';
import {
  NOTE_CHUNK_MAX_DATA,
  NoteTranscriptStatus,
  NoteUpType,
  decodeNoteChunk,
  decodeNoteManifest,
  encodeNoteAck,
  encodeNoteGetChunk,
  encodeNoteTranscript,
} from '../protocol/note-codec.ts';
import { parseAdp, decodeAdpcmToWav } from '../protocol/adpcm.ts';
import { Reassembler, toFrames } from '../protocol/framing.ts';
import type { NoteChunk, NoteManifest, NoteTranscript } from '../protocol/note-codec.ts';
import type { AsrEngine } from '../notes/asr/interface.ts';
import { peaksFromWav } from '../notes/waveform.ts';
import type { VoiceNote } from '../notes/types.ts';
import type { BleTransport, SyncLog } from './transport.ts';

/* What the puller needs the app to persist. The real implementation is
 * src/notes/store.ts; tests pass an in-memory one. */
export interface NoteSink {
  writeWav(id: string, bytes: Uint8Array): Promise<string>;
  saveNote(note: VoiceNote): Promise<void>;
  updateNote(id: string, patch: Partial<VoiceNote>): Promise<void>;
}

/** The part sync.ts and link.ts use. */
export interface NoteSync {
  handleNotification(char: string, value: Uint8Array): void;
  /** Resolves when no pull or transcript is in flight, or the deadline passes. */
  settle(timeoutMs?: number): Promise<void>;
}

export interface NotePullerOptions {
  transport: BleTransport;
  asr: AsrEngine;
  sink: NoteSink;
  log?: SyncLog;
  /** Round trip for one GET_CHUNK. One retry is attempted after this. */
  chunkTimeoutMs?: number;
  /** Unix seconds. Only used when both the manifest and header carry epoch 0. */
  now?: () => number;
  /** Fired after a transcript is stored. Fire-and-forget: an integration must
   *  never delay the panel's transcript reply. */
  onTranscribed?: (noteId: string) => void;
}

interface Waiter {
  key: string;
  timer: ReturnType<typeof setTimeout>;
  resolve: (chunk: NoteChunk) => void;
  reject: (err: Error) => void;
}

/* One board, one process. A foreground sync and the standing link can both hear
 * the same manifest while sharing a GATT connection; without this both would
 * write GET_CHUNK and the board would answer each request twice. */
const claimed = new Set<number>();

export class NotePuller implements NoteSync {
  private transport: BleTransport;
  private asr: AsrEngine;
  private sink: NoteSink;
  private log: SyncLog;
  private chunkTimeoutMs: number;
  private now: () => number;
  private onTranscribed?: (noteId: string) => void;

  private rx = new Reassembler();
  private waiters: Waiter[] = [];
  private inflight = new Set<number>();
  private tasks = new Set<Promise<void>>();

  constructor(opts: NotePullerOptions) {
    this.transport = opts.transport;
    this.asr = opts.asr;
    this.sink = opts.sink;
    this.log = opts.log ?? (() => {});
    this.chunkTimeoutMs = opts.chunkTimeoutMs ?? 5000;
    this.now = opts.now ?? (() => Math.floor(Date.now() / 1000));
    this.onTranscribed = opts.onTranscribed;
  }

  handleNotification(char: string, value: Uint8Array): void {
    if (char !== CHAR_NOTE_UP) return;

    let done;
    try {
      done = this.rx.push(value);
    } catch (err) {
      this.log(`note frame dropped: ${messages(err)}`);
      return;
    }
    if (!done) return;

    try {
      if (done.message[0] === NoteUpType.Manifest) {
        const manifest = decodeNoteManifest(done.message);
        if (manifest.pendingCount > 0 && manifest.noteId > 0) {
          this.track(this.pull(manifest));
        }
      } else if (done.message[0] === NoteUpType.Chunk) {
        this.acceptChunk(decodeNoteChunk(done.message));
      }
    } catch (err) {
      this.log(`note message discarded: ${messages(err)}`);
    }
  }

  async settle(timeoutMs = 15_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.tasks.size > 0 && Date.now() < deadline) {
      await sleep(20);
    }
  }

  private track(task: Promise<void>): void {
    const tracked = task.catch((err) => this.log(`note pull failed: ${messages(err)}`));
    this.tasks.add(tracked);
    void tracked.finally(() => this.tasks.delete(tracked));
  }

  private async pull(manifest: NoteManifest): Promise<void> {
    if (this.inflight.has(manifest.noteId) || claimed.has(manifest.noteId)) return;
    this.inflight.add(manifest.noteId);
    claimed.add(manifest.noteId);

    /* A real model takes seconds to load. Start it now, in parallel with the
     * chunk transfer, rather than after the last chunk lands. */
    const preloading = this.asr.preload().catch((err) => {
      this.log(`note model not preloaded: ${messages(err)}`);
    });

    let note: VoiceNote | null = null;
    try {
      note = await this.fetchAndStore(manifest);
    } catch (err) {
      this.log(`note ${manifest.noteId} not saved: ${messages(err)}`);
    } finally {
      this.inflight.delete(manifest.noteId);
      claimed.delete(manifest.noteId);
    }

    /* The board deleted its copy at ACK, so the next manifest may arrive while
     * this transcript runs. Transcribe outside the claim for exactly that. */
    if (note) {
      await preloading;
      await this.transcribe(note);
    }
  }

  private async fetchAndStore(manifest: NoteManifest): Promise<VoiceNote> {
    const total = manifest.totalBytes;
    if (total <= 0) throw new Error('manifest has no payload');

    const adp = new Uint8Array(total);
    let offset = 0;
    while (offset < total) {
      const want = Math.min(NOTE_CHUNK_MAX_DATA, total - offset);
      const chunk = await this.requestChunk(manifest.noteId, offset, want);
      if (chunk.noteId !== manifest.noteId || chunk.offset !== offset) {
        throw new Error(
          `chunk ${chunk.noteId}@${chunk.offset}, wanted ${manifest.noteId}@${offset}`
        );
      }
      if (chunk.data.length === 0 || chunk.data.length > want) {
        throw new Error(`chunk ${offset} carried ${chunk.data.length} of ${want} bytes`);
      }
      adp.set(chunk.data, offset);
      offset += chunk.data.length;
    }

    /* parseAdp verifies the payload CRC. Comparing it to the manifest catches a
     * board whose file changed between offering it and serving it. */
    const header = parseAdp(adp);
    if (header.payloadCrc !== manifest.payloadCrc) {
      throw new Error(`crc ${header.payloadCrc} does not match manifest ${manifest.payloadCrc}`);
    }

    const epoch = header.deviceEpoch || manifest.epochUtc || this.now();
    const durationMs = header.durationMs || manifest.durationMs;
    const id = `${epoch}-${manifest.noteId}`;
    /* Peaks come off the same bytes we are about to write: the samples are already
     * decoded here, and the card would otherwise have to read the file again. */
    const wav = decodeAdpcmToWav(adp);
    const wavUri = await this.sink.writeWav(id, wav);
    const note: VoiceNote = {
      id,
      deviceNoteId: manifest.noteId,
      createdAtEpoch: epoch,
      durationMs,
      wavUri,
      transcript: '',
      status: 'transcribing',
      modelId: this.asr.id,
      peaks: peaksFromWav(wav),
    };

    /* Persist before ACK: ACK is what deletes the only other copy. */
    await this.sink.saveNote(note);
    await this.write(encodeNoteAck({ noteId: manifest.noteId, payloadCrc: header.payloadCrc }));
    this.log(`note ${manifest.noteId}: ${total} bytes, ${durationMs}ms`);
    return note;
  }

  private async transcribe(note: VoiceNote): Promise<void> {
    const started = Date.now();
    let text: string;

    try {
      text = await this.asr.transcribeWav(note.wavUri, note.durationMs);
      const inferenceMs = Date.now() - started;
      await this.sink.updateNote(note.id, {
        transcript: text,
        status: 'ready',
        modelId: this.asr.id,
        inferenceMs,
      });
    } catch (err) {
      this.log(`note ${note.deviceNoteId} transcription failed: ${messages(err)}`);
      await this.sink.updateNote(note.id, {
        status: 'error',
        modelId: this.asr.id,
        inferenceMs: Date.now() - started,
      });
      try {
        await this.sendTranscript(note.deviceNoteId, NoteTranscriptStatus.AsrError, '');
      } catch (sendErr) {
        // The note is safely on the phone; the panel keeps waiting out its timeout.
        this.log(`note ${note.deviceNoteId} transcript not sent: ${messages(sendErr)}`);
      }
      return;
    }

    try {
      await this.sendTranscript(
        note.deviceNoteId,
        text.trim() ? NoteTranscriptStatus.Ok : NoteTranscriptStatus.Empty,
        text
      );
    } catch (err) {
      // The transcript is on the phone; a failed BLE reply must not mark it error.
      this.log(`note ${note.deviceNoteId} transcript not sent: ${messages(err)}`);
    } finally {
      this.onTranscribed?.(note.id);
    }
  }

  private async sendTranscript(
    noteId: number,
    status: NoteTranscriptStatus,
    text: string
  ): Promise<void> {
    const message: NoteTranscript = { noteId, status, text };
    await this.write(encodeNoteTranscript(message));
  }

  private acceptChunk(chunk: NoteChunk): void {
    const waiter = this.removeWaiter(keyOf(chunk.noteId, chunk.offset));
    if (!waiter) {
      this.log(`unsolicited chunk ${chunk.noteId}@${chunk.offset}`);
      return;
    }
    waiter.resolve(chunk);
  }

  private async requestChunk(noteId: number, offset: number, maxLen: number): Promise<NoteChunk> {
    let last: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await this.requestOnce(noteId, offset, maxLen);
      } catch (err) {
        last = err;
        if (attempt === 0) this.log(`chunk ${noteId}@${offset} timed out; retrying once`);
      }
    }
    throw new Error(`chunk ${noteId}@${offset} unavailable: ${messages(last)}`);
  }

  private requestOnce(noteId: number, offset: number, maxLen: number): Promise<NoteChunk> {
    const key = keyOf(noteId, offset);
    return new Promise<NoteChunk>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeWaiter(key);
        reject(new Error('timed out'));
      }, this.chunkTimeoutMs);

      const waiter: Waiter = {
        key,
        timer,
        resolve: (chunk) => resolve(chunk),
        reject,
      };
      this.waiters.push(waiter);

      void this.write(encodeNoteGetChunk({ noteId, offset, maxLen })).catch((err) => {
        const removed = this.removeWaiter(key);
        if (removed) removed.reject(err instanceof Error ? err : new Error(String(err)));
      });
    });
  }

  private removeWaiter(key: string): Waiter | null {
    const i = this.waiters.findIndex((w) => w.key === key);
    if (i < 0) return null;
    const [waiter] = this.waiters.splice(i, 1);
    clearTimeout(waiter.timer);
    return waiter;
  }

  private async write(message: Uint8Array): Promise<void> {
    for (const frame of toFrames(Opcode.NoteDown, message, this.transport.frameLimit?.())) {
      await this.transport.writeFrame(CHAR_NOTE_DOWN, frame);
    }
  }
}

const keyOf = (noteId: number, offset: number) => `${noteId}:${offset}`;
const messages = (err: unknown) => (err instanceof Error ? err.message : String(err));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
