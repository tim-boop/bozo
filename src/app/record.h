#pragma once

#include <stdint.h>

#include "ui/view_model.h"

namespace app {

/* Voice-note capture and its post-release UI. record_start() plays the cue,
 * opens the mic and spawns the capture/writer tasks; record_stop() finalises
 * the flash file. While record_busy() is true, neither deep sleep nor light
 * sleep may run - that includes the phone hand-off and transcript display. */
bool record_start();
void record_stop();

/* Poll after button handling: finalises the note when the capture task ends,
 * including the 10s hard limit, then advances the post-release timeouts. */
void record_tick();

bool record_busy();
uint32_t record_elapsed_ms();

/* What the panel should show for the note. `None` means the calendar. */
ui::NoteStage record_ui_state();

/* Bounded transcript receiver. `status`: 0 ok, 1 empty/inaudible, 2 ASR error.
 * Safe to call from the loop task (Checkpoint 4's BLE receiver does). */
void record_set_transcript(const char *text, uint8_t status);

/* Dismiss the transcript immediately (a button tap did it). */
void record_dismiss_ui();

const char *record_transcript();
uint32_t record_note_duration_ms();

}  // namespace app
