/* A note's trip from the phone to Todoist. Runs from the headless link as well as
 * the UI, so it may not import React. It is deliberately not awaited by the BLE
 * puller's transcript reply: the panel must never wait for a task list. */

import { loadNotes, updateNote } from '../../notes/store.ts';
import type { TodoistDelivery, VoiceNote } from '../../notes/types.ts';
import { createTodoistClient, TodoistError, type TodoistClient } from './api.ts';
import { loadTodoistConfig, loadTodoistToken, type TodoistConfig } from './store.ts';
import {
  audioComment,
  audioFileName,
  quickAddText,
  retryDelayMs,
  taskContent,
  taskDescription,
} from './task.ts';

/* A sender that died mid-request must not block the note forever. */
const STALE_SENDING_MS = 2 * 60_000;

/* Same-context overlap: the standing link and a foreground sweep share this
 * module, and two claims would be two tasks. */
const inflight = new Set<string>();

/* The structured label update fails silently for missing names, so create them
 * before applying labels to a task. */
const knownLabels = new Map<string, string>();

export function isTodoistEligible(note: VoiceNote, config: TodoistConfig): boolean {
  return (
    config.enabled &&
    note.status === 'ready' &&
    note.transcript.trim().length > 0 &&
    note.createdAtEpoch >= config.sinceEpoch
  );
}

/** Called once a transcript is stored. Fire and forget. */
export async function maybeDeliverNote(noteId: string): Promise<void> {
  const config = await loadTodoistConfig();
  if (!config?.enabled) return;

  const note = (await loadNotes()).find((n) => n.id === noteId);
  if (note && autoCandidate(note, config)) await send(note, config);

  const fresh = (await loadNotes()).find((n) => n.id === noteId);
  if (fresh && audioCandidate(fresh)) await attachAudio(fresh, config);
}

/** Retry anything left pending by an offline moment or a killed process. */
export async function sweepTodoist(): Promise<void> {
  const config = await loadTodoistConfig();
  if (!config?.enabled) return;

  for (const note of await loadNotes()) {
    if (autoCandidate(note, config)) {
      await send(note, config);
      const fresh = (await loadNotes()).find((n) => n.id === note.id);
      if (fresh && audioCandidate(fresh)) await attachAudio(fresh, config);
    } else if (audioCandidate(note)) {
      await attachAudio(note, config);
    }
  }

  for (const note of await loadNotes()) {
    if (note.todoist?.status === 'sent' && note.todoist.taskSync) {
      await syncTask(note.id, config);
    }
  }

  for (const note of await loadNotes()) {
    if (needsTaskUpdate(note)) await updateTask(note);
  }
}

/** A connection was fixed. Let previously refused notes try again. */
export async function retryFailedTodoist(): Promise<void> {
  const config = await loadTodoistConfig();
  if (!config) return;

  for (const note of await loadNotes()) {
    const delivery = note.todoist;
    if (!delivery) continue;

    if (delivery.status === 'failed' && isTodoistEligible(note, config)) {
      await updateNote(note.id, {
        todoist: {
          ...delivery,
          status: 'pending',
          error: undefined,
          attempts: 0,
          retryAt: 0,
          attemptedAt: Date.now(),
        },
      });
      continue;
    }

    if (delivery.status === 'sent' && delivery.audio?.status === 'failed') {
      await updateNote(note.id, {
        todoist: {
          ...delivery,
          audio: {
            ...delivery.audio,
            status: 'pending',
            error: undefined,
            attempts: 0,
            retryAt: 0,
            attemptedAt: Date.now(),
          },
        },
      });
    }
  }

  await sweepTodoist();
}

/** A person tapped Send now. Ignores the cutoff and the enabled switch. */
export async function deliverNoteNow(noteId: string): Promise<void> {
  const note = (await loadNotes()).find((n) => n.id === noteId);
  if (!note) return;

  const config = await loadTodoistConfig();
  if (!config) {
    await markFailed(noteId, 'Connect Todoist in Settings.');
    return;
  }

  /* A sent task with audio still to go is a retry of the attachment, not a
   * second task. */
  if (note.todoist?.status === 'sent') {
    if (note.todoist.audio && note.todoist.audio.status !== 'attached') {
      await attachAudio(note, config);
    }
    return;
  }

  if (!isSendable(note)) {
    await markFailed(noteId, 'Transcribe this note first.');
    return;
  }

  await send(note, config);
  const fresh = (await loadNotes()).find((n) => n.id === noteId);
  if (fresh && audioCandidate(fresh)) await attachAudio(fresh, config);
}

/** Create a fresh task for a note, even if it was already sent. The old task
 *  stays in Todoist; this is a deliberate duplicate. */
export async function resendNote(noteId: string): Promise<void> {
  const note = (await loadNotes()).find((n) => n.id === noteId);
  if (!note || !isSendable(note)) return;

  await updateNote(note.id, { todoist: undefined });
  await deliverNoteNow(noteId);
}

function autoCandidate(note: VoiceNote, config: TodoistConfig): boolean {
  if (!isTodoistEligible(note, config)) return false;

  const delivery = note.todoist;
  if (!delivery) return true;
  if (delivery.status === 'pending') return Date.now() >= (delivery.retryAt ?? 0);
  if (delivery.status === 'sending') {
    return Date.now() - (delivery.attemptedAt ?? 0) > STALE_SENDING_MS;
  }
  // Sent is done; failed waits for a person, because retrying a refused token
  // every time the Notes screen opens is how a settings problem becomes noise.
  return false;
}

function audioCandidate(note: VoiceNote): boolean {
  const delivery = note.todoist;
  const audio = delivery?.audio;
  if (!delivery || delivery.status !== 'sent' || !delivery.taskId || !audio) {
    return false;
  }

  if (audio.status === 'pending') return Date.now() >= (audio.retryAt ?? 0);
  if (audio.status === 'uploading') {
    return Date.now() - (audio.attemptedAt ?? 0) > STALE_SENDING_MS;
  }
  return false;
}

function isSendable(note: VoiceNote): boolean {
  return note.status === 'ready' && note.transcript.trim().length > 0;
}

async function send(note: VoiceNote, config: TodoistConfig): Promise<void> {
  if (inflight.has(note.id)) return;
  inflight.add(note.id);

  let retryAttempts = 1;

  try {
    const fresh = (await loadNotes()).find((n) => n.id === note.id);
    if (!fresh || !isSendable(fresh) || fresh.todoist?.status === 'sent') return;

    if (
      fresh.todoist?.status === 'sending' &&
      Date.now() - (fresh.todoist.attemptedAt ?? 0) < STALE_SENDING_MS
    ) {
      return;
    }

    if (!config.projectId) {
      await markFailed(note.id, 'Choose a Todoist project in Settings.');
      return;
    }

    const token = await loadTodoistToken();
    if (!token) {
      await markFailed(note.id, 'Reconnect Todoist in Settings.');
      return;
    }

    const priorAttempts = fresh.todoist?.attempts ?? 0;
    retryAttempts = priorAttempts + 1;

    const claimed = await updateNote(note.id, {
      todoist: {
        status: 'sending',
        attemptedAt: Date.now(),
        attempts: priorAttempts,
      },
    });
    if (!claimed) return;

    const client = createTodoistClient(token);

    if (config.smartAdd) {
      const created = await client.quickAdd(quickAddText(fresh, config), fresh.id);

      /* The task exists now. Mark it sent before the structured pass so a
       * failed description/label update retries without creating a second task. */
      await updateNote(note.id, {
        todoist: {
          status: 'sent',
          taskId: created.id,
          sentAt: Date.now(),
          taskTranscript: fresh.transcript,
          taskDescription: taskDescription(fresh),
          taskSync: 'pending',
          audio: config.attachAudio ? { status: 'pending' } : undefined,
        },
      });
      await syncTask(fresh.id, config, client);
      return;
    }

    const labels = config.labels.length ? await ensureLabels(client, config.labels) : [];
    const task = await client.createTask({
      content: taskContent(fresh.transcript),
      description: taskDescription(fresh),
      projectId: config.projectId,
      sectionId: config.sectionId ?? undefined,
      labels: labels.length ? labels : undefined,
      priority: config.priority ?? undefined,
      /* A retry after an ambiguous timeout reuses this, so it cannot become
       * a second task. */
      requestId: fresh.id,
    });

    await updateNote(note.id, {
      todoist: {
        status: 'sent',
        taskId: task.id,
        sentAt: Date.now(),
        taskTranscript: fresh.transcript,
        taskDescription: taskDescription(fresh),
        audio: config.attachAudio ? { status: 'pending' } : undefined,
      },
    });
  } catch (err) {
    const message = err instanceof TodoistError ? err.message : 'Todoist is unreachable.';
    if (err instanceof TodoistError && !err.retryable) {
      await markFailed(note.id, message);
    } else {
      const delay = retryDelayMs(retryAttempts);
      await markPending(note.id, message, retryAttempts, Date.now() + delay);
    }
  } finally {
    inflight.delete(note.id);
  }
}

async function attachAudio(note: VoiceNote, config: TodoistConfig): Promise<void> {
  const key = `${note.id}:audio`;
  if (inflight.has(key)) return;
  inflight.add(key);

  try {
    const fresh = (await loadNotes()).find((n) => n.id === note.id);
    const delivery = fresh?.todoist;
    if (!fresh || !delivery || delivery.status !== 'sent' || !delivery.taskId) return;
    if (!delivery.audio || delivery.audio.status === 'attached') return;
    if (
      delivery.audio.status === 'uploading' &&
      Date.now() - (delivery.audio.attemptedAt ?? 0) < STALE_SENDING_MS
    ) {
      return;
    }

    const token = await loadTodoistToken();
    if (!token) {
      await markAudioFailed(fresh.id, delivery, 'Reconnect Todoist in Settings.');
      return;
    }

    const uploading = {
      ...delivery,
      audio: {
        ...delivery.audio,
        status: 'uploading' as const,
        attemptedAt: Date.now(),
        error: undefined,
      },
    };
    await updateNote(fresh.id, { todoist: uploading });

    const client = createTodoistClient(token);
    let audio = uploading.audio;

    if (!audio.fileUrl) {
      const upload = await client.uploadFile(
        {
          uri: fresh.wavUri,
          name: audioFileName(fresh),
          type: 'audio/wav',
        },
        config.projectId ?? undefined
      );
      audio = {
        ...audio,
        fileUrl: upload.fileUrl,
        fileName: upload.fileName,
        fileType: upload.fileType,
        attemptedAt: Date.now(),
      };
      await updateNote(fresh.id, { todoist: { ...uploading, audio } });
    }

    if (!audio.fileUrl) {
      await markAudioFailed(fresh.id, uploading, 'Todoist returned no file URL.');
      return;
    }

    const comment = await client.createComment(
      delivery.taskId,
      audioComment(fresh),
      {
        fileUrl: audio.fileUrl,
        fileName: audio.fileName ?? audioFileName(fresh),
        fileType: audio.fileType ?? 'audio/wav',
      },
      `${fresh.id}:audio`
    );

    await updateNote(fresh.id, {
      todoist: {
        ...uploading,
        audio: {
          ...audio,
          status: 'attached',
          commentId: comment.id,
          attemptedAt: undefined,
          attempts: undefined,
          retryAt: undefined,
          error: undefined,
        },
      },
    });
  } catch (err) {
    const current = (await loadNotes()).find((n) => n.id === note.id);
    if (!current?.todoist) return;

    const message = audioErrorMessage(err);
    const retryable = !(err instanceof TodoistError) || err.retryable;
    if (retryable) {
      const attempts = (current.todoist.audio?.attempts ?? 0) + 1;
      const delay = retryDelayMs(attempts);
      await markAudio(
        current.id,
        current.todoist,
        'pending',
        message,
        attempts,
        Date.now() + delay
      );
    } else {
      await markAudio(current.id, current.todoist, 'failed', message);
    }
  } finally {
    inflight.delete(key);
  }
}

function audioErrorMessage(err: unknown): string {
  if (err instanceof TodoistError) {
    if (err.status === 400 || err.status === 403 || err.status === 413) {
      return 'Todoist refused the audio. Check your plan’s file size limit.';
    }
    return err.message;
  }
  return 'Audio upload failed. It will retry.';
}

async function markAudioFailed(
  noteId: string,
  delivery: TodoistDelivery,
  error: string
): Promise<void> {
  await markAudio(noteId, delivery, 'failed', error);
}

async function markAudio(
  noteId: string,
  delivery: TodoistDelivery,
  status: 'pending' | 'failed',
  error: string,
  attempts?: number,
  retryAt?: number
): Promise<void> {
  try {
    await updateNote(noteId, {
      todoist: {
        ...delivery,
        audio: {
          ...delivery.audio,
          status,
          error,
          attemptedAt: Date.now(),
          attempts,
          retryAt,
        },
      },
    });
  } catch {
    // A lost badge must not become an unhandled rejection in a headless task.
  }
}

function needsTaskUpdate(note: VoiceNote): boolean {
  const delivery = note.todoist;
  return (
    !!delivery &&
    delivery.status === 'sent' &&
    !!delivery.taskId &&
    note.status === 'ready' &&
    note.transcript.trim().length > 0 &&
    (delivery.taskTranscript !== note.transcript ||
      delivery.taskDescription !== taskDescription(note))
  );
}

async function syncTask(
  noteId: string,
  config: TodoistConfig,
  client?: TodoistClient
): Promise<void> {
  const note = (await loadNotes()).find((n) => n.id === noteId);
  const delivery = note?.todoist;
  if (!note || !delivery || delivery.status !== 'sent' || !delivery.taskId) return;

  const token = client ? null : await loadTodoistToken();
  const c = client ?? (token ? createTodoistClient(token) : null);
  if (!c) return;

  try {
    const labels = config.labels.length ? await ensureLabels(c, config.labels) : [];
    await c.updateTask(delivery.taskId, {
      description: taskDescription(note),
      labels: labels.length ? labels : undefined,
      priority: config.priority ?? undefined,
    });

    const current = (await loadNotes()).find((n) => n.id === note.id)?.todoist;
    if (current) {
      await updateNote(note.id, {
        todoist: {
          ...current,
          taskSync: undefined,
          taskDescription: taskDescription(note),
        },
      });
    }
  } catch {
    const current = (await loadNotes()).find((n) => n.id === note.id)?.todoist;
    if (current) {
      await updateNote(note.id, {
        todoist: { ...current, taskSync: 'failed' },
      });
    }
  }
}

async function updateTask(note: VoiceNote): Promise<void> {
  const delivery = note.todoist;
  if (!delivery?.taskId) return;

  const token = await loadTodoistToken();
  if (!token) return;

  try {
    const client = createTodoistClient(token);
    const description = taskDescription(note);
    await client.updateTask(delivery.taskId, {
      content: taskContent(note.transcript),
      description,
    });

    /* Merge onto the current record: audio may have changed while this ran. */
    const current = (await loadNotes()).find((n) => n.id === note.id)?.todoist;
    if (current) {
      await updateNote(note.id, {
        todoist: {
          ...current,
          taskTranscript: note.transcript,
          taskDescription: description,
        },
      });
    }
  } catch {
    // The next sweep retries; a task deleted in Todoist is not worth a badge.
  }
}

async function ensureLabels(client: TodoistClient, labels: string[]): Promise<string[]> {
  const unique = Array.from(new Set(labels.map((label) => label.trim()).filter(Boolean)));
  if (unique.length === 0) return [];

  if (unique.some((label) => !knownLabels.has(label.toLowerCase()))) {
    const existing = await client.listLabels();
    for (const label of existing) {
      knownLabels.set(label.name.toLowerCase(), label.name);
    }

    for (const label of unique) {
      const key = label.toLowerCase();
      if (knownLabels.has(key)) continue;
      const created = await client.createLabel(label);
      knownLabels.set(created.name.toLowerCase(), created.name);
    }
  }

  return unique.map((label) => knownLabels.get(label.toLowerCase()) ?? label);
}

async function markFailed(noteId: string, error: string): Promise<void> {
  await mark(noteId, { status: 'failed', error, attemptedAt: Date.now() });
}

async function markPending(
  noteId: string,
  error: string,
  attempts: number,
  retryAt: number
): Promise<void> {
  await mark(noteId, {
    status: 'pending',
    error,
    attemptedAt: Date.now(),
    attempts,
    retryAt,
  });
}

async function mark(noteId: string, delivery: TodoistDelivery): Promise<void> {
  try {
    await updateNote(noteId, { todoist: delivery });
  } catch {
    // A lost badge must not become an unhandled rejection in a headless task.
  }
}
