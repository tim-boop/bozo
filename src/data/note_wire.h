#ifndef DATA_NOTE_WIRE_H
#define DATA_NOTE_WIRE_H

#include <stddef.h>
#include <stdint.h>

namespace data {

/* The voice-note BLE message layouts, and nothing else.
 *
 * Same split as ble_wire.h: pure bytes here, connection and framing in
 * platform/ble, flash access in note_store. Every offset has a twin in
 * companion/src/protocol/note-codec.ts, so keep both sides in one commit.
 *
 * Little-endian throughout. Message byte 0 is the sub-message type; the opcode
 * lives in the 4-byte BLE frame header. See voice_notes.md section 4.3. */

constexpr uint8_t kNoteWireVersion = 1;

/* NoteUp (0x06, device -> phone): manifest then chunks. */
constexpr uint8_t kNoteUpManifest = 0x01;
constexpr uint8_t kNoteUpChunk = 0x02;

/* NoteDown (0x07, phone -> device): commands and transcript. */
constexpr uint8_t kNoteDownGetChunk = 0x01;
constexpr uint8_t kNoteDownAck = 0x02;
constexpr uint8_t kNoteDownTranscript = 0x03;

constexpr size_t kNoteManifestBytes = 24;
constexpr size_t kNoteChunkHeaderBytes = 12;
constexpr size_t kNoteChunkMaxData = 1400;
constexpr size_t kNoteChunkMaxBytes = kNoteChunkHeaderBytes + kNoteChunkMaxData;
constexpr size_t kNoteGetChunkBytes = 12;
constexpr size_t kNoteAckBytes = 12;
constexpr size_t kNoteTranscriptHeaderBytes = 8;
constexpr size_t kNoteTranscriptMaxText = 160;
constexpr size_t kNoteTranscriptMaxBytes =
    kNoteTranscriptHeaderBytes + kNoteTranscriptMaxText;

/* What the phone needs to pull one stored note. Mirrors NoteInfo in note_store.h
 * plus note_id, and is what note_store_next_pending() fills in. */
struct NoteManifestInfo {
  uint16_t pending_count;
  uint32_t note_id;
  uint32_t total_bytes;
  uint32_t duration_ms;
  uint32_t epoch_utc;
  uint32_t payload_crc;
};

struct NoteGetChunk {
  uint16_t max_len;
  uint32_t note_id;
  uint32_t offset;
};

struct NoteAck {
  uint32_t note_id;
  uint32_t payload_crc;
};

enum class NoteTranscriptStatus : uint8_t {
  Ok = 0,
  Empty = 1,
  AsrError = 2,
};

/* Decoded into a fixed buffer: the caller is on the NimBLE host task and must not
 * allocate, and 160 bytes is the whole wire limit anyway. NUL-terminated. */
struct NoteTranscript {
  uint8_t status;
  uint32_t note_id;
  size_t text_len;
  char text[kNoteTranscriptMaxText + 1];
};

/* All encoders return bytes written, or 0 when the buffer is too small or a
 * field cannot be represented. They do not validate semantic ranges (note_id
 * existence, CRC correctness): the caller owns those facts. */

size_t note_wire_encode_manifest(uint8_t *buf, size_t cap,
                                 const NoteManifestInfo &m);

size_t note_wire_encode_chunk(uint8_t *buf, size_t cap, uint32_t note_id,
                              uint32_t offset, const uint8_t *data,
                              size_t data_len);

/* Decoders return false on any short, wrong-version, wrong-type or out-of-range
 * message, leaving `out` untouched. Rejecting is always safe here: the phone
 * retries, and a half-understood command must never touch flash. */
bool note_wire_decode_get_chunk(const uint8_t *msg, size_t len,
                                NoteGetChunk *out);
bool note_wire_decode_ack(const uint8_t *msg, size_t len, NoteAck *out);
bool note_wire_decode_transcript(const uint8_t *msg, size_t len,
                                 NoteTranscript *out);

}  // namespace data

#endif  // DATA_NOTE_WIRE_H
