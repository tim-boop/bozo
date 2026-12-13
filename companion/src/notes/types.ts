/* A voice note as the phone keeps it, after the board's flash copy is gone. */

export type NoteStatus = 'transcribing' | 'ready' | 'error';

/* A note's trip to Todoist. Absent means "not eligible" - integration off, no
 * transcript, or older than the cutoff - not "failed". */
export type TodoistDeliveryStatus = 'pending' | 'sending' | 'sent' | 'failed';

export type TodoistAudioStatus = 'pending' | 'uploading' | 'attached' | 'failed';

export interface TodoistAudioDelivery {
  status: TodoistAudioStatus;
  /** From Todoist's upload response. Kept so a retry does not upload twice. */
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  /** The comment carrying the audio. */
  commentId?: string;
  error?: string;
  attemptedAt?: number;
  attempts?: number;
  /** Do not retry a pending upload before this Unix ms. */
  retryAt?: number;
}

export interface TodoistDelivery {
  status: TodoistDeliveryStatus;
  /** Todoist's own task id, once created. */
  taskId?: string;
  /** When the task was created, Unix ms. */
  sentAt?: number;
  /** Why the last attempt failed; cleared on success. */
  error?: string;
  /** When the last attempt started, Unix ms. A stale `sending` is reclaimable. */
  attemptedAt?: number;
  /** The transcript the Todoist task currently carries. A mismatch means the
   *  note was retranscribed and the task needs an update. */
  taskTranscript?: string;
  /** The description the task currently carries, so a format change reaches it. */
  taskDescription?: string;
  /** Structured post-create work still to do: description, labels, priority. */
  taskSync?: 'pending' | 'failed';
  /** Consecutive failed task sends, for backoff. */
  attempts?: number;
  /** Do not retry a pending send before this Unix ms. */
  retryAt?: number;
  /** Present only when audio was attempted for this note. */
  audio?: TodoistAudioDelivery;
}

export interface VoiceNote {
  /** `${deviceEpoch}-${noteId}`. Stable across a retried pull of the same note. */
  id: string;
  deviceNoteId: number;
  /** Unix seconds from the note's own ADP header. */
  createdAtEpoch: number;
  durationMs: number;
  /** file:// path under the app's document directory. */
  wavUri: string;
  transcript: string;
  status: NoteStatus;
  modelId: string;
  /** Wall clock for the last transcription, for comparing models on one note. */
  inferenceMs?: number;
  /* 40 bars, 0..1, computed once from the WAV when it was written (see
   * waveform.ts). Optional because notes saved before this existed are backfilled
   * on first read rather than rewritten in a migration. */
  peaks?: number[];
  /** Companion-side delivery state. Optional so notes saved before Todoist
   *  existed still load, and so an ineligible note has no badge at all. */
  todoist?: TodoistDelivery;
}
