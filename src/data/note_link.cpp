#include "data/note_link.h"

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

#include "data/note_store.h"
#include "platform/ble.h"

namespace data {

namespace {

enum class CmdKind : uint8_t { None, GetChunk, Ack, Transcript };

struct Command {
  CmdKind kind;
  NoteGetChunk get;
  NoteAck ack;
  NoteTranscript transcript;
};

constexpr uint32_t kManifestConnectDelayMs = 500;
constexpr uint32_t kManifestRepeatMs = 2000;
constexpr uint32_t kManifestRepeatWindowMs = 5000;

SemaphoreHandle_t g_mux = nullptr;
volatile bool g_cmd_pending = false;
Command g_cmd = {};

volatile bool g_transcript_pending = false;
NoteTranscript g_transcript = {};

bool g_was_connected = false;
bool g_manifest_due = false;
NoteManifestInfo g_manifest = {};
uint32_t g_manifest_next_ms = 0;
uint32_t g_manifest_until_ms = 0;
uint32_t g_last_serial_seen = 0;

uint8_t g_chunk_data[kNoteChunkMaxData];
uint8_t g_chunk_msg[kNoteChunkMaxBytes];

bool lock(uint32_t ms = 50) {
  if (g_mux == nullptr) return false;
  return xSemaphoreTake(g_mux, pdMS_TO_TICKS(ms)) == pdTRUE;
}

void unlock() {
  if (g_mux != nullptr) xSemaphoreGive(g_mux);
}

bool time_reached(uint32_t deadline) {
  return (int32_t)(millis() - deadline) >= 0;
}

/* Queue a manifest for whatever note is next, or cancel the offer when nothing
 * is pending. Repeated notifies cover a phone that subscribes just after the
 * connection event; the first NoteDown command ends the repeats. */
void arm_manifest(uint32_t delay_ms) {
  if (!note_store_next_pending(&g_manifest)) {
    g_manifest_due = false;
    return;
  }
  const uint32_t now = millis();
  g_manifest_due = true;
  g_manifest_next_ms = now + delay_ms;
  g_manifest_until_ms = now + kManifestRepeatWindowMs;
}

void send_manifest() {
  uint8_t buf[kNoteManifestBytes];
  const size_t n = note_wire_encode_manifest(buf, sizeof(buf), g_manifest);
  if (n == 0 ||
      !platform::ble_notify(platform::BleChannel::NoteUp, buf, n)) {
    g_manifest_next_ms = millis() + 250;
    return;
  }

  const uint32_t now = millis();
  g_manifest_next_ms = now + kManifestRepeatMs;
  if (now >= g_manifest_until_ms) g_manifest_due = false;
  Serial.printf("[ble] note manifest -> phone id=%lu bytes=%lu pending=%u\n",
                (unsigned long)g_manifest.note_id,
                (unsigned long)g_manifest.total_bytes,
                (unsigned)g_manifest.pending_count);
}

void handle_get_chunk(const NoteGetChunk &get) {
  const size_t want =
      get.max_len > kNoteChunkMaxData ? kNoteChunkMaxData : get.max_len;
  const int got =
      note_store_read_chunk(get.note_id, get.offset, g_chunk_data, want);
  if (got <= 0) {
    Serial.printf("[ble] note chunk %lu@%lu unavailable (%d)\n",
                  (unsigned long)get.note_id, (unsigned long)get.offset, got);
    return;
  }

  const size_t n = note_wire_encode_chunk(g_chunk_msg, sizeof(g_chunk_msg),
                                          get.note_id, get.offset, g_chunk_data,
                                          (size_t)got);
  if (n == 0) return;
  if (!platform::ble_notify(platform::BleChannel::NoteUp, g_chunk_msg, n)) {
    Serial.printf("[ble] note chunk %lu@%lu notify failed\n",
                  (unsigned long)get.note_id, (unsigned long)get.offset);
    return;
  }
  if (get.offset == 0) {
    Serial.printf("[ble] note chunk stream -> phone id=%lu\n",
                  (unsigned long)get.note_id);
  }
}

void handle_ack(const NoteAck &ack) {
  if (!note_store_ack_delete(ack.note_id, ack.payload_crc)) return;
  g_last_serial_seen = note_store_saved_serial();
  arm_manifest(0);
}

void handle_transcript(const NoteTranscript &transcript) {
  if (!lock()) return;
  g_transcript = transcript;
  g_transcript_pending = true;
  unlock();
  Serial.printf("[ble] note transcript id=%lu status=%u len=%u\n",
                (unsigned long)transcript.note_id, (unsigned)transcript.status,
                (unsigned)transcript.text_len);
}

}  // namespace

void note_link_begin() {
  if (g_mux == nullptr) g_mux = xSemaphoreCreateMutex();
  g_last_serial_seen = note_store_saved_serial();
  g_was_connected = false;
  g_manifest_due = false;
  g_cmd_pending = false;
  g_transcript_pending = false;
}

void note_link_on_message(const uint8_t *msg, size_t len) {
  if (msg == nullptr || len < 2 || msg[1] != kNoteWireVersion) return;

  Command cmd = {};
  switch (msg[0]) {
  case kNoteDownGetChunk:
    if (!note_wire_decode_get_chunk(msg, len, &cmd.get)) return;
    cmd.kind = CmdKind::GetChunk;
    break;
  case kNoteDownAck:
    if (!note_wire_decode_ack(msg, len, &cmd.ack)) return;
    cmd.kind = CmdKind::Ack;
    break;
  case kNoteDownTranscript:
    if (!note_wire_decode_transcript(msg, len, &cmd.transcript)) return;
    cmd.kind = CmdKind::Transcript;
    break;
  default:
    return;
  }

  if (!lock()) return;
  g_cmd = cmd;
  g_cmd_pending = true;
  unlock();
}

void note_link_tick() {
  const uint32_t now = millis();

  const uint32_t serial = note_store_saved_serial();
  if (serial != g_last_serial_seen) {
    g_last_serial_seen = serial;
    if (platform::ble_connected()) arm_manifest(0);
  }

  const bool connected = platform::ble_connected();
  if (connected && !g_was_connected) arm_manifest(kManifestConnectDelayMs);
  g_was_connected = connected;

  Command cmd = {};
  bool have_cmd = false;
  if (g_cmd_pending && lock()) {
    cmd = g_cmd;
    g_cmd_pending = false;
    have_cmd = true;
    unlock();
  }

  if (have_cmd) {
    switch (cmd.kind) {
    case CmdKind::GetChunk:
      // The phone is pulling this note; stop offering it.
      g_manifest_due = false;
      handle_get_chunk(cmd.get);
      break;
    case CmdKind::Ack:
      g_manifest_due = false;
      handle_ack(cmd.ack);
      break;
    case CmdKind::Transcript:
      handle_transcript(cmd.transcript);
      break;
    case CmdKind::None:
      break;
    }
  }

  if (!connected) {
    g_manifest_due = false;
    return;
  }
  if (!g_manifest_due) return;
  if (time_reached(g_manifest_until_ms)) {
    g_manifest_due = false;
    return;
  }
  if (time_reached(g_manifest_next_ms)) send_manifest();
}

bool note_link_take_transcript(NoteTranscript *out) {
  if (out == nullptr || !g_transcript_pending) return false;
  if (!lock()) return false;
  if (!g_transcript_pending) {
    unlock();
    return false;
  }
  *out = g_transcript;
  g_transcript_pending = false;
  unlock();
  return true;
}

}  // namespace data
