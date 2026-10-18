#ifndef PLATFORM_AUDIO_H
#define PLATFORM_AUDIO_H

namespace platform {

/* Initialises the I2C bus and ES8311 codec (lib/waveshare_audio).
 *
 * EXIO1 (audio rail) is owned by platform/power and raised in power_init()
 * before this runs. Audio is best-effort: failures log and leave audio disabled
 * without blocking boot. The output stream is kept closed between clicks so
 * light sleep does not glitch an active I2S/DAC path. */
void audio_init();

/* Play the navigation "plip" once. Non-blocking: signals an internal playback
 * task and returns immediately, so the caller can start the e-paper render right
 * away and the click plays alongside it. Rapid calls collapse into at most one
 * queued replay. Silent no-op if audio_init() did not succeed. */
void audio_play_click();

/* True from the moment a click is requested until its PCM has drained through the
 * I2S DMA and the DAC has been powered back down. The gate on light sleep:
 * stopping the CPU mid-clip freezes the DMA and truncates the click into a pop. */
bool audio_busy();

/* Retire the codec for good: no further clicks, and the output stream closed if a
 * clip happened to be in flight. Call before dropping the audio rail on the way
 * into deep sleep; audio_play_click() is a no-op afterwards, and a wake re-runs
 * audio_init() from scratch. */
void audio_stop();

}  // namespace platform

#endif  // PLATFORM_AUDIO_H
