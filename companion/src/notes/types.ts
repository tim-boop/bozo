/* A voice note as the phone keeps it, after the board's flash copy is gone. */

export type NoteStatus = 'transcribing' | 'ready' | 'error';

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
}
