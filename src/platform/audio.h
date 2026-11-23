#ifndef PLATFORM_AUDIO_H
#define PLATFORM_AUDIO_H

#include <stddef.h>

namespace platform {

/* Initialises the I2C bus and ES8311 codec (lib/waveshare_audio).
 *
 * EXIO1 (audio rail) is owned by platform/power and raised in power_init()
 * before this runs. Audio is best-effort: failures log and leave audio disabled
 * without blocking boot. The output stream is kept closed between clips so
 * light sleep does not glitch an active I2S/DAC path. `self_test` plays one
 * plip at the end unless the caller is about to record. */
void audio_init(bool self_test = true);

/* Play the navigation "plip" once. Non-blocking: signals an internal playback
 * task and returns immediately, so the caller can start the e-paper render right
 * away and the click plays alongside it. Rapid calls collapse into at most one
 * queued replay. Silent no-op if audio_init() did not succeed. */
void audio_play_click();

/* Non-blocking record-stop cue: the start chime pitched down one octave. */
void audio_play_record_stop_cue();

/* Play the record-start cue and return only once its PCM has drained and the
 * playback stream is CLOSED. The mic shares the codec/I2S with the speaker, so
 * opening the record stream before this returns records the cue and can corrupt
 * the shared channel. */
void audio_play_record_cue_blocking();

/* Open the microphone as 16 kHz / mono / 16-bit. Only valid after the cue has
 * drained (see above); returns false if the codec is unavailable or busy. */
bool audio_record_open();

/* Read exactly `len` bytes of PCM (blocking, up to the driver's 1s timeout).
 * Returns `len` on success, -1 on failure. */
int audio_record_read(void *buf, size_t len);

/* Close the microphone stream. Idempotent. */
void audio_record_close();

bool audio_record_active();

/* True from the moment a click is requested until its PCM has drained through the
 * I2S DMA and the DAC has been powered back down, or while the record stream is
 * open. The gate on light sleep: stopping the CPU mid-clip or mid-capture freezes
 * the DMA and truncates or corrupts the audio. */
bool audio_busy();

/* Retire the codec for good: no further clicks, and the output stream closed if a
 * clip happened to be in flight. Call before dropping the audio rail on the way
 * into deep sleep; audio_play_click() is a no-op afterwards, and a wake re-runs
 * audio_init() from scratch. */
void audio_stop();

}  // namespace platform

#endif  // PLATFORM_AUDIO_H
