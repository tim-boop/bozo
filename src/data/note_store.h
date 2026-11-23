#ifndef DATA_NOTE_STORE_H
#define DATA_NOTE_STORE_H

#include <stddef.h>
#include <stdint.h>

#include "data/note_wire.h"

namespace data {

constexpr uint32_t kNoteSampleRate = 16000;
constexpr uint32_t kNoteMaxMs = 10000;
constexpr uint32_t kNoteMaxSamples = kNoteMaxMs * kNoteSampleRate / 1000;
constexpr uint32_t kNoteMaxPayload = kNoteMaxSamples / 2;

/* 36-byte header plus payload, as stored at `/ffat/notes/note_NNNNNN.adp`. */
struct NoteInfo {
  uint32_t id;
  uint32_t duration_ms;
  uint32_t payload_len;
  uint32_t total_bytes;
  uint32_t epoch;
  uint32_t payload_crc;
};

/* Open the temp capture file and reset the ADPCM encoder. */
bool note_store_begin_capture();

/* Encode 16-bit mono PCM into the open capture. At most kNoteMaxSamples are
 * accepted; later samples are dropped. */
bool note_store_write_pcm(const int16_t *samples, size_t count);

/* Finalise the capture: write the header, fsync and rename the temp file.
 * Returns false (and leaves no note) if nothing could be written. */
bool note_store_finish_capture(uint32_t epoch);

/* Close and delete the temp file, leaving any saved note untouched. */
void note_store_abort_capture();

/* Info for the most recently finalised note in this boot. */
bool note_store_last(NoteInfo *out);

/* Changes whenever a capture is finalised, so the BLE side can tell "a new note
 * landed" without relying on note ids, which are reused after an ACK delete. */
uint32_t note_store_saved_serial();

/* Fill `out` with the pending note to offer next: the one just recorded if it is
 * still on flash, otherwise the oldest. False when nothing is pending. */
bool note_store_next_pending(NoteManifestInfo *out);

/* Read up to `max_len` bytes at an absolute file offset (the header is offset 0).
 * Returns the byte count, 0 at EOF, or -1 on a filesystem error. */
int note_store_read_chunk(uint32_t note_id, uint32_t offset, uint8_t *buf,
                          size_t max_len);

/* Delete a note only if `crc32` matches the CRC stored in its header. */
bool note_store_ack_delete(uint32_t note_id, uint32_t crc32);

}  // namespace data

#endif  // DATA_NOTE_STORE_H
