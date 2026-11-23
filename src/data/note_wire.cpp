#include "data/note_wire.h"

#include <string.h>

namespace data {

namespace {

/* Same little-endian helpers as ble_wire.cpp: explicit offsets so each function
 * reads like the spec table it mirrors. */
uint16_t rd16(const uint8_t *p) { return (uint16_t)(p[0] | ((uint16_t)p[1] << 8)); }
void wr16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}
uint32_t rd32(const uint8_t *p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) |
         ((uint32_t)p[3] << 24);
}
void wr32(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
  p[2] = (uint8_t)(v >> 16);
  p[3] = (uint8_t)(v >> 24);
}

bool type_is(const uint8_t *msg, size_t len, uint8_t type) {
  return len >= 2 && msg[0] == type && msg[1] == kNoteWireVersion;
}

}  // namespace

/* -------------------------------------------------------------- NoteUp: TX */

size_t note_wire_encode_manifest(uint8_t *buf, size_t cap,
                                 const NoteManifestInfo &m) {
  if (buf == nullptr || cap < kNoteManifestBytes) return 0;
  buf[0] = kNoteUpManifest;
  buf[1] = kNoteWireVersion;
  wr16(buf + 2, m.pending_count);
  wr32(buf + 4, m.note_id);
  wr32(buf + 8, m.total_bytes);
  wr32(buf + 12, m.duration_ms);
  wr32(buf + 16, m.epoch_utc);
  wr32(buf + 20, m.payload_crc);
  return kNoteManifestBytes;
}

size_t note_wire_encode_chunk(uint8_t *buf, size_t cap, uint32_t note_id,
                              uint32_t offset, const uint8_t *data,
                              size_t data_len) {
  if (buf == nullptr || data_len > kNoteChunkMaxData) return 0;
  const size_t total = kNoteChunkHeaderBytes + data_len;
  if (cap < total || (data_len > 0 && data == nullptr)) return 0;
  buf[0] = kNoteUpChunk;
  buf[1] = kNoteWireVersion;
  wr16(buf + 2, (uint16_t)data_len);
  wr32(buf + 4, note_id);
  wr32(buf + 8, offset);
  if (data_len > 0) memcpy(buf + kNoteChunkHeaderBytes, data, data_len);
  return total;
}

/* ------------------------------------------------------------ NoteDown: RX */

bool note_wire_decode_get_chunk(const uint8_t *msg, size_t len,
                                NoteGetChunk *out) {
  if (msg == nullptr || out == nullptr ||
      !type_is(msg, len, kNoteDownGetChunk) || len < kNoteGetChunkBytes) {
    return false;
  }

  const uint16_t max_len = rd16(msg + 2);
  const uint32_t note_id = rd32(msg + 4);
  const uint32_t offset = rd32(msg + 8);
  if (max_len == 0 || max_len > kNoteChunkMaxData || note_id == 0) return false;

  out->max_len = max_len;
  out->note_id = note_id;
  out->offset = offset;
  return true;
}

bool note_wire_decode_ack(const uint8_t *msg, size_t len, NoteAck *out) {
  if (msg == nullptr || out == nullptr || !type_is(msg, len, kNoteDownAck) ||
      len < kNoteAckBytes) {
    return false;
  }

  const uint32_t note_id = rd32(msg + 4);
  if (note_id == 0) return false;

  out->note_id = note_id;
  out->payload_crc = rd32(msg + 8);
  return true;
}

bool note_wire_decode_transcript(const uint8_t *msg, size_t len,
                                 NoteTranscript *out) {
  if (msg == nullptr || out == nullptr ||
      !type_is(msg, len, kNoteDownTranscript) || len < kNoteTranscriptHeaderBytes) {
    return false;
  }

  const uint8_t status = msg[2];
  const uint8_t text_len = msg[3];
  const uint32_t note_id = rd32(msg + 4);
  if (status > (uint8_t)NoteTranscriptStatus::AsrError ||
      text_len > kNoteTranscriptMaxText ||
      len < kNoteTranscriptHeaderBytes + text_len) {
    return false;
  }

  memcpy(out->text, msg + kNoteTranscriptHeaderBytes, text_len);
  out->text[text_len] = '\0';
  out->status = status;
  out->note_id = note_id;
  out->text_len = text_len;
  return true;
}

}  // namespace data
