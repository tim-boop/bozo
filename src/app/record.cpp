#include "app/record.h"

#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/stream_buffer.h>
#include <freertos/task.h>

#include "app/panel.h"
#include "data/note_store.h"
#include "input/buttons.h"
#include "platform/audio.h"
#include "platform/ble.h"
#include "platform/clock.h"
#include "platform/led.h"
#include "platform/note_fs.h"

namespace app {

namespace {

constexpr uint32_t kMinCaptureMs = 250;
/* A deep-sleep wake brings the radio up after the panel, so 3s lost more
 * transcripts than it saved power. */
constexpr uint32_t kNoteConnectWaitMs = 20000;
constexpr uint32_t kNoteTranscribeTimeoutMs = 20000;
constexpr uint32_t kNoteTranscriptShowMs = 10000;
constexpr uint32_t kNoteToastMs = 3000;
constexpr size_t kCaptureChunkSamples = 320;  // 20ms at 16 kHz
constexpr size_t kStreamBytes = 16 * 1024;
constexpr size_t kStreamTriggerBytes = 2;  // unblock on any complete sample
constexpr uint32_t kCaptureTaskStack = 4096;
constexpr uint32_t kWriterTaskStack = 4096;
constexpr UBaseType_t kCapturePriority = 7;
constexpr UBaseType_t kWriterPriority = 6;
constexpr BaseType_t kTaskCore = 0;

enum class Phase : uint8_t { Idle, Recording, Finishing };

Phase g_phase = Phase::Idle;
StreamBufferHandle_t g_stream = nullptr;
TaskHandle_t g_capture_task = nullptr;
TaskHandle_t g_writer_task = nullptr;

volatile bool g_stop_requested = false;
volatile bool g_capture_done = false;
volatile bool g_writer_done = false;
volatile bool g_discard = false;
volatile uint32_t g_samples = 0;

uint32_t g_started_ms = 0;
bool g_ring_logged = false;

ui::NoteStage g_stage = ui::NoteStage::None;
uint32_t g_stage_deadline_ms = 0;
uint32_t g_connect_deadline_ms = 0;
uint32_t g_note_duration_ms = 0;
char g_transcript[168];

#ifdef CAL_FAKE_TRANSCRIPT
constexpr uint32_t kFakeTranscribeMs = 1200;
const char kFakeTranscript[] =
    "Call the dentist tomorrow and move the Friday dinner to seven.";
#endif

int16_t g_capture_buf[kCaptureChunkSamples];
int16_t g_writer_buf[kCaptureChunkSamples];

bool time_reached(uint32_t deadline) { return (int32_t)(millis() - deadline) >= 0; }

void copy_text(char *dst, size_t cap, const char *src) {
  if (cap == 0) return;
  size_t i = 0;
  if (src != nullptr) {
    for (; src[i] != '\0' && i + 1 < cap; ++i) dst[i] = src[i];
  }
  dst[i] = '\0';
}

void enter_stage(ui::NoteStage stage, uint32_t now, uint32_t hold_ms) {
  g_stage = stage;
  g_stage_deadline_ms = now + hold_ms;
  panel_mark_dirty();
}

void show_toast(ui::NoteStage stage) { enter_stage(stage, millis(), kNoteToastMs); }

void apply_transcript(const char *text, uint8_t status) {
  g_connect_deadline_ms = 0;
  const uint32_t now = millis();
  if (status == 0 && text != nullptr && text[0] != '\0') {
    copy_text(g_transcript, sizeof(g_transcript), text);
    enter_stage(ui::NoteStage::Transcript, now, kNoteTranscriptShowMs);
    return;
  }
  if (status == 1) {
    copy_text(g_transcript, sizeof(g_transcript), "NO SPEECH DETECTED");
    enter_stage(ui::NoteStage::Transcript, now, kNoteTranscriptShowMs);
    return;
  }
  copy_text(g_transcript, sizeof(g_transcript), "TRANSCRIPTION FAILED");
  enter_stage(ui::NoteStage::Error, now, kNoteToastMs);
}

void start_post_release(uint32_t released_ms) {
  g_note_duration_ms = (uint32_t)((uint64_t)g_samples * 1000u / data::kNoteSampleRate);
  g_transcript[0] = '\0';
#ifdef CAL_FAKE_TRANSCRIPT
  g_connect_deadline_ms = 0;
  enter_stage(ui::NoteStage::Transcribing, released_ms, kFakeTranscribeMs);
#else
  const bool connected = platform::ble_connected();
  g_connect_deadline_ms = connected ? 0 : released_ms + kNoteConnectWaitMs;
  enter_stage(ui::NoteStage::Transcribing, released_ms,
              connected ? kNoteTranscribeTimeoutMs
                        : kNoteConnectWaitMs + kNoteTranscribeTimeoutMs);
#endif
}

void capture_task(void *) {
  while (!g_stop_requested) {
    if (!input::pwr_pressed()) break;

    const uint32_t remaining = data::kNoteMaxSamples - g_samples;
    if (remaining == 0) break;
    const size_t want =
        remaining < kCaptureChunkSamples ? remaining : kCaptureChunkSamples;

    const int got = platform::audio_record_read(g_capture_buf, want * 2);
    if (got <= 0) break;

    g_samples += (uint32_t)got / 2;

    size_t sent = 0;
    while (sent < (size_t)got) {
      const size_t wrote =
          xStreamBufferSend(g_stream, (const uint8_t *)g_capture_buf + sent,
                            (size_t)got - sent, pdMS_TO_TICKS(100));
      if (wrote == 0) {
        if (!g_ring_logged) {
          g_ring_logged = true;
          Serial.println("[record] PCM ring full - dropped chunk");
        }
        break;
      }
      sent += wrote;
    }
  }

  if (millis() - g_started_ms < kMinCaptureMs) g_discard = true;
  platform::audio_record_close();
  g_capture_done = true;
  vTaskDelete(nullptr);
}

void writer_task(void *) {
  for (;;) {
    const size_t got = xStreamBufferReceive(g_stream, g_writer_buf, sizeof(g_writer_buf),
                                            pdMS_TO_TICKS(50));
    if (got > 0) {
      data::note_store_write_pcm(g_writer_buf, got / 2);
      continue;
    }
    if (g_capture_done) break;
  }
  g_writer_done = true;
  vTaskDelete(nullptr);
}

void delete_tasks() {
  if (g_capture_task != nullptr) {
    vTaskDelete(g_capture_task);
    g_capture_task = nullptr;
  }
  if (g_writer_task != nullptr) {
    vTaskDelete(g_writer_task);
    g_writer_task = nullptr;
  }
}

void finish_session() {
  const uint32_t released_ms = millis();
  g_phase = Phase::Finishing;
  g_stop_requested = true;

  uint32_t deadline = millis() + 2000;
  while (!g_capture_done && millis() < deadline) vTaskDelay(pdMS_TO_TICKS(5));
  platform::audio_record_close();
  if (!g_capture_done) {
    Serial.println("[record] capture task did not stop - forcing it down");
    g_capture_done = true;
    if (g_capture_task != nullptr) {
      vTaskDelete(g_capture_task);
      g_capture_task = nullptr;
    }
  }

  deadline = millis() + 3000;
  while (!g_writer_done && millis() < deadline) vTaskDelay(pdMS_TO_TICKS(5));
  if (!g_writer_done) {
    Serial.println("[record] writer task did not drain - dropping the note");
    g_discard = true;
    g_writer_done = true;
    if (g_writer_task != nullptr) {
      vTaskDelete(g_writer_task);
      g_writer_task = nullptr;
    }
  }

  if (g_stream != nullptr) {
    vStreamBufferDelete(g_stream);
    g_stream = nullptr;
  }

  const bool saved = !g_discard && g_samples > 0 &&
                     data::note_store_finish_capture(platform::clock_epoch());
  if (!saved) data::note_store_abort_capture();

  platform::led_set_recording(false);
  if (saved) {
    platform::led_signal_saved();
    platform::audio_play_record_stop_cue();
  } else if (!g_discard) {
    platform::led_signal_error();
  }

  platform::note_fs_unmount();
  if (saved) {
    start_post_release(released_ms);
  } else {
    g_stage = ui::NoteStage::None;
    panel_mark_dirty();
  }
  g_phase = Phase::Idle;
}

}  // namespace

bool record_start() {
  if (g_phase != Phase::Idle || g_stage != ui::NoteStage::None) return false;

  g_stop_requested = false;
  g_capture_done = false;
  g_writer_done = false;
  g_discard = false;
  g_samples = 0;
  g_ring_logged = false;

  platform::audio_play_record_cue_blocking();
  if (!input::pwr_pressed()) {
    platform::audio_record_close();
    return false;
  }

  if (!data::note_store_begin_capture()) {
    platform::audio_record_close();
    platform::note_fs_unmount();
    return false;
  }
  if (!platform::audio_record_open()) {
    platform::audio_record_close();
    data::note_store_abort_capture();
    platform::note_fs_unmount();
    return false;
  }

  g_stream = xStreamBufferCreate(kStreamBytes, kStreamTriggerBytes);
  if (g_stream == nullptr) {
    platform::audio_record_close();
    data::note_store_abort_capture();
    platform::note_fs_unmount();
    return false;
  }

  g_started_ms = millis();
  g_phase = Phase::Recording;
  platform::led_set_recording(true);

  if (xTaskCreatePinnedToCore(writer_task, "note_writer", kWriterTaskStack, nullptr,
                              kWriterPriority, &g_writer_task, kTaskCore) != pdPASS) {
    g_phase = Phase::Idle;
    platform::led_set_recording(false);
    platform::audio_record_close();
    data::note_store_abort_capture();
    platform::note_fs_unmount();
    vStreamBufferDelete(g_stream);
    g_stream = nullptr;
    return false;
  }

  if (xTaskCreatePinnedToCore(capture_task, "note_capture", kCaptureTaskStack, nullptr,
                              kCapturePriority, &g_capture_task, kTaskCore) != pdPASS) {
    g_capture_done = true;
    g_phase = Phase::Idle;
    platform::led_set_recording(false);
    platform::audio_record_close();
    data::note_store_abort_capture();
    delete_tasks();
    platform::note_fs_unmount();
    vStreamBufferDelete(g_stream);
    g_stream = nullptr;
    return false;
  }

  g_stage = ui::NoteStage::Recording;
  Serial.println("[record] listening");
  return true;
}

void record_stop() {
  if (g_phase == Phase::Recording) finish_session();
}

void record_tick() {
  if (g_phase == Phase::Recording && g_capture_done) {
    finish_session();
    return;
  }
  if (g_phase != Phase::Idle || g_stage == ui::NoteStage::None) return;

  const uint32_t now = millis();
  switch (g_stage) {
    case ui::NoteStage::Transcribing:
#ifdef CAL_FAKE_TRANSCRIPT
      if (time_reached(g_stage_deadline_ms)) {
        apply_transcript(kFakeTranscript, 0);
        break;
      }
#endif
      if (g_connect_deadline_ms != 0) {
        if (platform::ble_connected()) {
          g_connect_deadline_ms = 0;
          /* The connect wait is its own budget; a link established on its last
         * second still gets the full transfer window. */
          g_stage_deadline_ms = now + kNoteTranscribeTimeoutMs;
        } else if (time_reached(g_connect_deadline_ms)) {
          show_toast(ui::NoteStage::SavedOffline);
          break;
        }
      }
      if (g_connect_deadline_ms == 0 && time_reached(g_stage_deadline_ms))
        show_toast(ui::NoteStage::SavedOffline);
      break;

    case ui::NoteStage::Transcript:
    case ui::NoteStage::SavedOffline:
    case ui::NoteStage::Error:
      if (time_reached(g_stage_deadline_ms)) {
        g_stage = ui::NoteStage::None;
        g_stage_deadline_ms = 0;
        g_transcript[0] = '\0';
        panel_mark_dirty();
      }
      break;

    case ui::NoteStage::None:
    case ui::NoteStage::Recording:
      break;
  }
}

bool record_busy() { return g_phase != Phase::Idle || g_stage != ui::NoteStage::None; }

uint32_t record_elapsed_ms() {
  if (g_phase == Phase::Idle) return 0;
  const uint32_t elapsed = millis() - g_started_ms;
  return elapsed > data::kNoteMaxMs ? data::kNoteMaxMs : elapsed;
}

ui::NoteStage record_ui_state() { return g_stage; }

void record_set_transcript(const char *text, uint8_t status) {
  if (g_stage != ui::NoteStage::Transcribing) return;
  apply_transcript(text, status);
}

void record_dismiss_ui() {
  if (g_stage == ui::NoteStage::None) return;
  g_stage = ui::NoteStage::None;
  g_stage_deadline_ms = 0;
  g_connect_deadline_ms = 0;
  g_transcript[0] = '\0';
  panel_mark_dirty();
}

const char *record_transcript() { return g_transcript; }

uint32_t record_note_duration_ms() { return g_note_duration_ms; }

}  // namespace app
