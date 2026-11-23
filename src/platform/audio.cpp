#include "platform/audio.h"

#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

// Vendored audio stack (lib/waveshare_audio). These are the component's public
// entry points; the -I paths that make them resolvable live in platformio.ini.
#include "codec_board.h"                // set_codec_board_type()
#include "codec_init.h"                 // codec_init_cfg_t, init_codec(), get_playback_handle()
#include "esp_codec_dev.h"              // esp_codec_dev_open/write/set_out_vol
#include "port_i2c.h"                   // I2cMasterBus

#include "platform/epaper_config.h"     // I2C pins, board constants
#include "assets/elec_plip.h"           // elec_plip_pcm[] nav click (private to this file)
#include "assets/record_chime.h"        // record_chime_pcm[] start cue (private to this file)
#include "assets/record_stop_chime.h"   // record_stop_chime_pcm[] stop cue (private)

namespace platform {

namespace {

const char *TAG = "audio";

/* The board name whose pin/codec map is compiled into the vendored
 * codec_board (board_cfg.h): ES8311, I2C sda18/scl8, I2S mclk19/bclk21/ws22. */
constexpr char kBoardName[] = "C6_ePaper_1_54";

/* Codec output stream format. Must match how the click asset was converted
 * (see assets/elec_plip.h): 16 kHz, 2-channel, 16-bit. */
constexpr int kSampleRate = 16000;
constexpr int kChannels = 2;
constexpr int kBitsPerSample = 16;

/* 0..100. Tuned on hardware to 70 (the vendor's 100 was too loud for a desk
 * device). Tune here if it needs more/less. */
constexpr int kOutputVolume = 70;

/* How much of the click can still be sitting in the I2S DMA after
 * esp_codec_dev_write() returns. i2s_channel_write() blocks only until the last
 * byte has been COPIED into the DMA ring, not until it has been clocked out - and
 * the ring is the IDF default 6 descriptors x 240 frames = 1440 frames = 90ms at
 * 16kHz. Wait past that before powering the DAC back down, or we amputate the tail
 * of the clip and the amputation IS a pop. 150ms leaves margin. */
constexpr uint32_t kDrainMs = 150;

/* Playback task. Priority 6 sits just above the LVGL flush task (5, core 0) so
 * it can preempt the slow e-paper SPI flush to refill the I2S DMA, then blocks
 * again - it's DMA-bound, so it can't starve the paint. Stack matches the
 * vendor's audio task. C6 is single-core, so this is preemptive overlap. */
constexpr uint32_t kTaskStack = 4096;
constexpr UBaseType_t kTaskPriority = 6;
constexpr BaseType_t kTaskCore = 0;

/* Whether the whole chain came up. Gates audio_play_click() so a failed
 * bring-up degrades to silence instead of touching an unopened codec. */
bool g_ok = false;

constexpr int kRecordChannels = 1;
constexpr float kRecordGainDb = 30.0f;

esp_codec_dev_handle_t g_playback = nullptr;
esp_codec_dev_handle_t g_record = nullptr;
TaskHandle_t g_task = nullptr;

/* The playback and record handles share one I2S peripheral. Serialise every
 * open/write/close so a cue can never overlap the mic. */
SemaphoreHandle_t g_stream_lock = nullptr;

bool g_record_active = false;

/* Set from the start cue until the mic closes. It also rejects a click that was
 * already queued when the user began a recording, so playback can never overlap
 * the shared I2S channel. */
volatile bool g_record_mode = false;

/* Whether the output stream is currently open - i.e. the ES8311's DAC is powered,
 * and the I2S channel is enabled and clocking MCLK/BCLK/WS at the codec.
 *
 * This is deliberately NOT the steady state. See stream_open() for why. Touched
 * only from the audio task, plus audio_stop() on the way into deep sleep, by
 * which point the window has been idle for minutes. */
bool g_stream_open = false;

/* Set when a click is requested, cleared when its PCM has drained. Written on the
 * loop task and the audio task; a plain volatile bool is enough because the only
 * question anyone asks is "is it safe to stop the CPU", and the answer only ever
 * needs to be conservative (a stale `true` costs one skipped light sleep). */
volatile bool g_playing = false;

enum class Cue : uint8_t { Click, RecordStop };
volatile Cue g_cue = Cue::Click;

/* Open the codec stream for the duration of a single clip and close it when done.
 * Leaving I2S + DAC enabled while idle causes audible ticks across light-sleep
 * clock gating and burns idle current. Note: the vendored driver logs a benign
 * `i2s_channel_disable(): the channel has not been enabled yet` on reopen. */
bool stream_open() {
  if (g_stream_open) return true;
  esp_codec_dev_sample_info_t fs = {};
  fs.bits_per_sample = kBitsPerSample;
  fs.channel = kChannels;
  fs.sample_rate = kSampleRate;
  if (esp_codec_dev_open(g_playback, &fs) != 0) {
    ESP_LOGE(TAG, "codec open failed");
    return false;
  }
  g_stream_open = true;
  return true;
}

void stream_close() {
  if (!g_stream_open) return;
  esp_codec_dev_close(g_playback);
  g_stream_open = false;
}

/* Push the selected cue PCM to the codec. Blocking (DMA-drains the ~0.2s clip) -
 * runs only on the audio task, never on a caller. */
void play_cue_pcm() {
  if (!g_ok || g_playback == nullptr) return;
  if (g_stream_lock == nullptr ||
      xSemaphoreTake(g_stream_lock, pdMS_TO_TICKS(2000)) != pdTRUE)
    return;
  // A record may have started while this cue waited for the lock.
  if (g_record_mode) {
    xSemaphoreGive(g_stream_lock);
    return;
  }
  const Cue cue = g_cue;
  const unsigned char *pcm =
      cue == Cue::RecordStop ? record_stop_chime_pcm : elec_plip_pcm;
  const unsigned int pcm_len = cue == Cue::RecordStop
                                   ? record_stop_chime_pcm_len
                                   : elec_plip_pcm_len;
  if (stream_open()) {
    // esp_codec_dev_write wants a non-const buffer; the data lives in flash and
    // is only read, so casting away const is safe here.
    esp_codec_dev_write(g_playback, const_cast<unsigned char *>(pcm),
                        (int)pcm_len);
    // The write returned when the last byte reached the DMA ring, not the
    // speaker. Hold the DAC up until the ring has drained (see kDrainMs).
    vTaskDelay(pdMS_TO_TICKS(kDrainMs));
    stream_close();
  }
  xSemaphoreGive(g_stream_lock);
}

/* Sleep until asked to play, then play once. Using ulTaskNotifyTake as a binary
 * gate (clear-on-take) means presses arriving mid-clip collapse into at most one
 * queued replay - the click never stutters or backs up into a long queue.
 *
 * g_playing stays true across the drain and the close, so audio_busy() keeps light
 * sleep off the CPU until the clip has physically finished and the DAC is down. */
void audio_task(void *) {
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    play_cue_pcm();
    g_playing = false;
  }
}

}  // namespace

void audio_init(bool self_test) {
  if (g_stream_lock == nullptr) g_stream_lock = xSemaphoreCreateMutex();
  if (g_stream_lock == nullptr) {
    ESP_LOGE(TAG, "stream lock create failed; audio disabled");
    return;
  }

  // 1) I2C bus. Shared singleton; the codec stack picks the same port up again
  //    via the IDF driver registry rather than re-initialising it.
  I2cMasterBus *bus = I2cMasterBus::requestInstance(
      ESP32_I2C_SCL_PIN, ESP32_I2C_SDA_PIN, ESP32_I2C_DEV_NUM);
  if (bus == nullptr) {
    ESP_LOGE(TAG, "I2C bus init failed; audio disabled");
    return;
  }

  // 2) The audio rail (EXIO1) is already up: platform/power raised it in
  //    power_init(), before panel init, and drops it again before deep sleep. This
  //    file deliberately does NOT touch rails - see the header.

  // 3) ES8311 codec + I2S. init_codec brings up the data path per the board map.
  set_codec_board_type(kBoardName);
  codec_init_cfg_t cfg = {};
  cfg.in_mode = CODEC_I2S_MODE_TDM;
  cfg.out_mode = CODEC_I2S_MODE_TDM;
  cfg.in_use_tdm = false;
  cfg.reuse_dev = false;
  if (init_codec(&cfg) != 0) {
    ESP_LOGE(TAG, "codec init failed; audio disabled");
    return;
  }

  // 4) Both handles come from the same codec; the stream is opened on demand.
  g_playback = get_playback_handle();
  g_record = get_record_handle();
  if (g_playback == nullptr || g_record == nullptr) {
    ESP_LOGE(TAG, "no codec handle (play=%p rec=%p); audio disabled", g_playback,
             g_record);
    g_playback = nullptr;
    g_record = nullptr;
    return;
  }
  // Open once here purely to prove the stream works and to record the volume,
  // then close it again: the output path is powered only while a clip is playing
  // (see stream_open() - an idling open stream is what made the speaker tick).
  if (!stream_open()) {
    ESP_LOGE(TAG, "codec open failed; audio disabled");
    g_playback = nullptr;
    return;
  }
  esp_codec_dev_set_out_vol(g_playback, kOutputVolume);
  stream_close();
  g_ok = true;

  // 5) Spawn the playback task so clicks overlap the (slow) e-paper refresh
  //    instead of blocking the caller. Must exist before we can signal a play.
  if (xTaskCreatePinnedToCore(audio_task, "audio_click", kTaskStack, nullptr,
                              kTaskPriority, &g_task, kTaskCore) != pdPASS) {
    ESP_LOGE(TAG, "audio task create failed; audio disabled");
    g_ok = false;
    g_task = nullptr;
    return;
  }

  ESP_LOGI(TAG, "audio ready");
  if (self_test) audio_play_click();  // one plip = "audio is alive"
}

/* Non-blocking: just wakes the audio task and returns, so the caller can kick off
 * the e-paper render immediately and the click plays alongside it. No-op until a
 * successful audio_init() has created the task. */
void audio_play_click() {
  if (!g_ok || g_task == nullptr) return;
  g_cue = Cue::Click;
  g_playing = true;  // before the notify, so audio_busy() can never miss a clip
  xTaskNotifyGive(g_task);
}

void audio_play_record_stop_cue() {
  if (!g_ok || g_task == nullptr) return;
  g_cue = Cue::RecordStop;
  g_playing = true;
  xTaskNotifyGive(g_task);
}

void audio_play_record_cue_blocking() {
  if (!g_ok || g_playback == nullptr) return;
  g_record_mode = true;
  if (g_stream_lock == nullptr ||
      xSemaphoreTake(g_stream_lock, pdMS_TO_TICKS(2000)) != pdTRUE) {
    g_record_mode = false;
    return;
  }
  if (stream_open()) {
    esp_codec_dev_write(g_playback,
                        const_cast<unsigned char *>(record_chime_pcm),
                        (int)record_chime_pcm_len);
    vTaskDelay(pdMS_TO_TICKS(kDrainMs));
    stream_close();
  }
  xSemaphoreGive(g_stream_lock);
}

bool audio_record_open() {
  if (!g_ok || g_record == nullptr) return false;
  if (g_record_active) return true;
  if (g_stream_lock == nullptr ||
      xSemaphoreTake(g_stream_lock, pdMS_TO_TICKS(2000)) != pdTRUE)
    return false;

  // The cue must already have drained; belt-and-braces for any future caller.
  stream_close();

  esp_codec_dev_sample_info_t fs = {};
  fs.bits_per_sample = kBitsPerSample;
  fs.channel = kRecordChannels;
  fs.sample_rate = kSampleRate;
  if (esp_codec_dev_open(g_record, &fs) != 0) {
    ESP_LOGE(TAG, "record open failed");
    xSemaphoreGive(g_stream_lock);
    return false;
  }
  esp_codec_dev_set_in_gain(g_record, kRecordGainDb);
  g_record_active = true;
  g_record_mode = true;
  xSemaphoreGive(g_stream_lock);
  return true;
}

int audio_record_read(void *buf, size_t len) {
  if (!g_ok || g_record == nullptr || !g_record_active) return -1;
  // The vendored read returns OK, not a byte count; it either fills `len` or
  // fails, so report the requested size.
  return esp_codec_dev_read(g_record, buf, (int)len) == 0 ? (int)len : -1;
}

void audio_record_close() {
  if (g_stream_lock == nullptr ||
      xSemaphoreTake(g_stream_lock, pdMS_TO_TICKS(2000)) != pdTRUE) {
    g_record_mode = false;
    return;
  }
  g_record_mode = false;
  if (g_record_active && g_record != nullptr) {
    esp_codec_dev_close(g_record);
    g_record_active = false;
  }
  xSemaphoreGive(g_stream_lock);
}

bool audio_record_active() { return g_record_active; }

bool audio_busy() { return g_playing || g_record_active || g_record_mode; }

void audio_stop() {
  if (!g_ok) return;
  g_ok = false;  // no new clicks from here; the task just waits forever
  if (g_stream_lock != nullptr &&
      xSemaphoreTake(g_stream_lock, pdMS_TO_TICKS(1000)) == pdTRUE) {
    if (g_record_active) {
      esp_codec_dev_close(g_record);
      g_record_active = false;
    }
    if (g_playback != nullptr) stream_close();
    xSemaphoreGive(g_stream_lock);
  }
  g_record_mode = false;
  g_playing = false;
}

}  // namespace platform
