/* Screen-level actions on a saved note. The transcript reply to the board only
 * happens during the pull; a re-transcribe here is local to the phone. */

import { activeAsrEngine } from './asr/active.ts';
import { loadNotes, updateNote } from './store.ts';
import type { VoiceNote } from './types.ts';

export async function retranscribeNote(id: string): Promise<VoiceNote | null> {
  const note = (await loadNotes()).find((n) => n.id === id);
  if (!note) return null;

  const engine = activeAsrEngine();
  const started = Date.now();
  try {
    const transcript = await engine.transcribeWav(note.wavUri, note.durationMs);
    return await updateNote(id, {
      transcript,
      status: 'ready',
      modelId: engine.id,
      inferenceMs: Date.now() - started,
    });
  } catch {
    return await updateNote(id, {
      status: 'error',
      modelId: engine.id,
      inferenceMs: Date.now() - started,
    });
  }
}
