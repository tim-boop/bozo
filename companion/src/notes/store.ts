/* Note metadata in AsyncStorage, audio in the document directory. Written from
 * the headless link as well as the UI, so no React or device store here. Every
 * mutation is serialised: an update must not read a list a save is rewriting. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';

import { reconcileActivity, recordNoteActivity } from './activity-store.ts';
import { peaksFromWav } from './waveform.ts';
import type { TodoistAudioDelivery, TodoistDelivery, VoiceNote } from './types.ts';

const KEY = 'bozo.notes.v1';
const DIR = 'notes';

function notesDir(): Directory {
  return new Directory(Paths.document, DIR);
}

function wavFile(id: string): File {
  return new File(notesDir(), `${id}.wav`);
}

export function noteWavUri(id: string): string {
  return wavFile(id).uri;
}

async function readRaw(): Promise<VoiceNote[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isVoiceNote).map(sanitiseDelivery) : [];
  } catch {
    return [];
  }
}

/* A bad delivery record costs the badge, never the note. */
function sanitiseDelivery(note: VoiceNote): VoiceNote {
  if (note.todoist && !isTodoistDelivery(note.todoist)) {
    delete note.todoist;
  } else if (note.todoist?.audio && !isTodoistAudio(note.todoist.audio)) {
    delete note.todoist.audio;
  }
  return note;
}

function isTodoistDelivery(value: unknown): value is TodoistDelivery {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<TodoistDelivery>;
  return (
    (v.status === 'pending' ||
      v.status === 'sending' ||
      v.status === 'sent' ||
      v.status === 'failed') &&
    (v.taskId === undefined || typeof v.taskId === 'string') &&
    (v.sentAt === undefined || typeof v.sentAt === 'number') &&
    (v.error === undefined || typeof v.error === 'string') &&
    (v.attemptedAt === undefined || typeof v.attemptedAt === 'number') &&
    (v.taskTranscript === undefined || typeof v.taskTranscript === 'string') &&
    (v.taskDescription === undefined || typeof v.taskDescription === 'string') &&
    (v.taskSync === undefined || v.taskSync === 'pending' || v.taskSync === 'failed') &&
    (v.attempts === undefined || typeof v.attempts === 'number') &&
    (v.retryAt === undefined || typeof v.retryAt === 'number') &&
    (v.audio === undefined || (typeof v.audio === 'object' && v.audio !== null))
  );
}

function isTodoistAudio(value: unknown): value is TodoistAudioDelivery {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<TodoistAudioDelivery>;
  return (
    (v.status === 'pending' ||
      v.status === 'uploading' ||
      v.status === 'attached' ||
      v.status === 'failed') &&
    (v.fileUrl === undefined || typeof v.fileUrl === 'string') &&
    (v.fileName === undefined || typeof v.fileName === 'string') &&
    (v.fileType === undefined || typeof v.fileType === 'string') &&
    (v.commentId === undefined || typeof v.commentId === 'string') &&
    (v.error === undefined || typeof v.error === 'string') &&
    (v.attemptedAt === undefined || typeof v.attemptedAt === 'number') &&
    (v.attempts === undefined || typeof v.attempts === 'number') &&
    (v.retryAt === undefined || typeof v.retryAt === 'number')
  );
}

async function writeRaw(notes: VoiceNote[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(notes));
  } catch {
    // A lost list costs the screen's history, never a note still on the board:
    // the board is only ACKed after this write returns without throwing.
    throw new Error('could not save note list');
  }
}

let queue: Promise<unknown> = Promise.resolve();

/* Read-modify-write under one chain. Two syncs can overlap (the standing link
 * and a foreground sync share the process), and without this the second save
 * could resurrect a list that was just shortened by a delete. */
function mutate<T>(fn: (notes: VoiceNote[]) => T | Promise<T>): Promise<T> {
  const next = queue.then(async () => {
    const notes = await readRaw();
    const result = await fn(notes);
    await writeRaw(notes);
    return result;
  });
  queue = next.catch(() => undefined);
  return next;
}

export async function loadNotes(): Promise<VoiceNote[]> {
  await backfillPeaks();
  const notes = await readRaw();
  await reconcileActivity(notes);
  return notes.sort((a, b) => b.createdAtEpoch - a.createdAtEpoch);
}

/* Notes saved before peaks existed get them once, on first read. Deliberately not
 * inside readRaw: that runs within mutate, and a write inside a read inside a
 * read-modify-write is how a list gets resurrected after a delete. */
async function backfillPeaks(): Promise<void> {
  const notes = await readRaw();
  if (notes.every((note) => note.peaks && note.peaks.length > 0)) return;

  await mutate(async (list) => {
    for (const note of list) {
      if (note.peaks && note.peaks.length > 0) continue;
      const peaks = await peaksFor(note);
      if (peaks) note.peaks = peaks;
    }
  });
}

async function peaksFor(note: VoiceNote): Promise<number[] | null> {
  try {
    const file = new File(note.wavUri);
    if (!file.exists) return null;
    return peaksFromWav(await file.bytes());
  } catch {
    // No bars is a card without a drawing; it is not worth losing the note over.
    return null;
  }
}

export async function saveNote(note: VoiceNote): Promise<void> {
  await mutate((notes) => {
    const i = notes.findIndex((n) => n.id === note.id);
    /* A retried pull of the same note must not erase its delivery state. */
    if (i >= 0) notes[i] = { ...note, todoist: notes[i].todoist };
    else notes.push(note);
    notes.sort((a, b) => b.createdAtEpoch - a.createdAtEpoch);
  });
  await recordNoteActivity(note);
}

export async function updateNote(id: string, patch: Partial<VoiceNote>): Promise<VoiceNote | null> {
  return mutate((notes) => {
    const i = notes.findIndex((n) => n.id === id);
    if (i < 0) return null;
    const next = { ...notes[i], ...patch, id: notes[i].id };
    notes[i] = next;
    return next;
  });
}

/** Writes the decoded WAV and returns its uri. Throws before the board is ACKed
 * if the file cannot be persisted. */
export async function writeNoteWav(id: string, bytes: Uint8Array): Promise<string> {
  const dir = notesDir();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = wavFile(id);
  file.write(bytes);
  return file.uri;
}

export async function deleteNote(id: string): Promise<void> {
  await mutate((notes) => {
    const i = notes.findIndex((n) => n.id === id);
    if (i >= 0) notes.splice(i, 1);
  });
  try {
    const file = wavFile(id);
    if (file.exists) file.delete();
  } catch {
    // The metadata is gone; a stranded file is only disk, not a visible note.
  }
}

function isVoiceNote(value: unknown): value is VoiceNote {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<VoiceNote>;
  return (
    typeof v.id === 'string' &&
    typeof v.deviceNoteId === 'number' &&
    typeof v.createdAtEpoch === 'number' &&
    typeof v.durationMs === 'number' &&
    typeof v.wavUri === 'string' &&
    typeof v.transcript === 'string' &&
    typeof v.modelId === 'string' &&
    (v.inferenceMs === undefined || typeof v.inferenceMs === 'number') &&
    (v.peaks === undefined ||
      (Array.isArray(v.peaks) && v.peaks.every((p) => typeof p === 'number'))) &&
    (v.status === 'transcribing' || v.status === 'ready' || v.status === 'error')
  );
}
