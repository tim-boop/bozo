#ifndef DATA_NOTE_LINK_H
#define DATA_NOTE_LINK_H

#include <stddef.h>
#include <stdint.h>

#include "data/note_wire.h"

namespace data {

/* Voice-note transfer over the BLE link, split from ble_source so the calendar
 * path stays unaware of the flash note store.
 *
 * Threading matches the calendar link: NoteDown writes land on the NimBLE host
 * task and are only decoded into a command slot, while every filesystem access
 * and notification happens in note_link_tick() on the loop task. */

void note_link_begin();

/* Called on the NimBLE host task for a complete NoteDown message. */
void note_link_on_message(const uint8_t *msg, size_t len);

/* Pump from the loop task (ble_source_tick does this). Offers pending notes,
 * serves GetChunk, deletes ACKed notes, and drains NoteDown commands. */
void note_link_tick();

/* Take a transcript delivered by the phone, if one is waiting. The caller is
 * responsible for showing it; this module never touches the UI. */
bool note_link_take_transcript(NoteTranscript *out);

}  // namespace data

#endif  // DATA_NOTE_LINK_H
