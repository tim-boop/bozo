/* The append-only activity ledger in AsyncStorage. Keyed by note id, never
 * shortened by a delete: that is what keeps deleted notes in the year. Writes
 * are serialised because the standing link and a foreground sync can save two
 * notes at once. This is a history, not a note: storage failures are swallowed
 * so they can never fail a note save or its ACK. */

import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  emptyLedger,
  mergeLedger,
  mergeMissingNotes,
  pruneLedger,
  type ActivityEntry,
  type ActivityLedger,
  type ActivityNote,
} from './activity.ts';

const KEY = 'bozo.note-activity.v1';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

let queue: Promise<unknown> = Promise.resolve();

function parse(raw: string): ActivityLedger | null {
  try {
    const value = JSON.parse(raw) as Partial<ActivityLedger> | null;
    if (
      !value ||
      value.v !== 1 ||
      typeof value.notes !== 'object' ||
      value.notes === null ||
      Array.isArray(value.notes)
    ) {
      return null;
    }

    const notes: Record<string, ActivityEntry> = {};
    for (const [id, rawEntry] of Object.entries(value.notes as Record<string, unknown>)) {
      const entry = rawEntry as Partial<ActivityEntry> | null;
      if (!entry || typeof entry.day !== 'string' || !DAY.test(entry.day)) continue;
      if (typeof entry.ms !== 'number' || !Number.isFinite(entry.ms)) continue;
      notes[id] = { day: entry.day, ms: entry.ms };
    }
    return { v: 1, seeded: value.seeded === true, notes };
  } catch {
    return null;
  }
}

async function readRaw(): Promise<ActivityLedger> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (parse(raw) ?? emptyLedger()) : emptyLedger();
  } catch {
    return emptyLedger();
  }
}

async function persist(ledger: ActivityLedger): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(pruneLedger(ledger, new Date())));
  } catch {
    // Losing a square is not worth failing a note save over.
  }
}

/* Read-modify-write under one chain, same shape as store.ts's note queue. */
function mutate<T>(fn: (ledger: ActivityLedger) => T | Promise<T>): Promise<T> {
  const next = queue.then(async () => {
    const ledger = await readRaw();
    const result = await fn(ledger);
    await persist(ledger);
    return result;
  });
  queue = next.catch(() => undefined);
  return next;
}

export async function loadActivity(): Promise<ActivityLedger> {
  return pruneLedger(await readRaw(), new Date());
}

/* Reconcile the ledger with the notes on the phone: notes it has never seen are
 * added, known ones keep their ingest day. Runs on every load so a ledger lost
 * to a reinstall, or notes taken by a build without this ledger, come back
 * instead of leaving the chart empty for good. */
export async function reconcileActivity(notes: ActivityNote[]): Promise<void> {
  const current = await readRaw();
  if (current.seeded && notes.every((note) => current.notes[note.id])) return;

  await mutate((ledger) => {
    ledger.notes = mergeMissingNotes(ledger, notes).notes;
    ledger.seeded = true;
  });
}

/* Called after a note's own list has been written. Upsert makes a retry safe. */
export async function recordNoteActivity(note: ActivityNote): Promise<void> {
  await mutate((ledger) => {
    const merged = mergeLedger(ledger, [note]);
    ledger.notes = merged.notes;
  });
}
