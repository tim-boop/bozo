/* Wires the pure note puller to the app's real storage and ASR engine.
 *
 * Kept apart from note-sync.ts so that file stays importable by `node --test`
 * with no AsyncStorage, filesystem or native module behind it. */

import { maybeDeliverNote } from '../integrations/todoist/deliver.ts';
import { activeAsrEngine } from '../notes/asr/active.ts';
import { saveNote, updateNote, writeNoteWav } from '../notes/store.ts';
import { NotePuller, type NotePullerOptions, type NoteSink } from './note-sync.ts';

const sink: NoteSink = {
  writeWav: (id, bytes) => writeNoteWav(id, bytes),
  saveNote: (note) => saveNote(note),
  updateNote: async (id, patch) => {
    await updateNote(id, patch);
  },
};

export function createDeviceNotePuller(
  transport: NotePullerOptions['transport'],
  log?: NotePullerOptions['log']
): NotePuller {
  return new NotePuller({
    transport,
    asr: activeAsrEngine(),
    sink,
    log,
    onTranscribed: (noteId) => {
      void maybeDeliverNote(noteId).catch(() => undefined);
    },
  });
}
