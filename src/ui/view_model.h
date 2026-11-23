#ifndef UI_VIEW_MODEL_H
#define UI_VIEW_MODEL_H

#include <stdint.h>

#include "model/day.h"
#include "model/event.h"

namespace ui {

/* The voice-note overlay's lifecycle, as far as the renderer is concerned.
 * `None` means the ordinary calendar, so every existing ViewModel use stays
 * unchanged. The app owns the timing behind these stages. */
enum class NoteStage : uint8_t {
  None,
  Recording,
  Transcribing,
  Transcript,
  SavedOffline,
  Error,
};

/* A plain description of exactly what to draw - no LVGL types, no calendar
 * source, no navigation object. The app builds this each render; screen_render
 * consumes it. This struct is the whole reason ui/ can stay ignorant of data/,
 * input/, app/ and hardware. Pointer fields are borrowed for the duration of
 * the render only (the app owns the backing storage). */
struct ViewModel {
  const char *date_label;   // spine text, e.g. "TUESDAY 22 JUL"

  /* The two status flags. nullptr on either means "don't draw this flag" - the
   * same absent-means-absent idiom as `placeholder` below.
   *
   * This is how the resting (asleep) view is expressed. The board spends nearly
   * all of its life showing an image nobody is navigating, and the flags answer
   * questions - which axis do the buttons control, which calendar is this - that
   * only have a reader while a finger is on a button. So app/ nulls them for the
   * image it leaves on the glass before deep sleep, and the panel reduces to the
   * one thing a passer-by wants: the day and its events.
   *
   * app/ decides, not ui/: `source_name` carries either a calendar name or a
   * SYNC/OFFLINE/ERR badge, and ui/ has no way to tell those apart (nor should
   * it - that's data/ semantics). See app::status_badge(). */
  const char *source_name;  // active calendar "Personal" / a badge / nullptr
  const char *axis_hint;    // "DAY" / "EVT" / "SRC", or nullptr to omit

  const model::CalendarEvent *events;  // the day's events (borrowed)
  model::Window window;                // which slice is on screen
  int current_index;                   // absolute index of NOW, or -1

  /* One line drawn in place of the event list when the day has no events to
   * show yet, e.g. "SYNCING". nullptr for an ordinary day.
   *
   * Without it a day whose fetch is still in flight looks EXACTLY like a day
   * with nothing on it - same spine, same empty list - and the only difference
   * is a small flag in the corner. Paging quickly through a few uncached days,
   * that reads as "my calendar is empty" rather than "hold on". */
  const char *placeholder;

  /* Voice-note overlay. `None` draws the calendar as above; any other stage
   * replaces the event list while the spine stays put. `note_body` is the
   * transcript or a short status line, borrowed like every other pointer. */
  NoteStage note_stage = NoteStage::None;
  uint16_t note_seconds_max = 10;
  const char *note_body = nullptr;
};

/* Everything the BLE build's pairing screen needs to draw - a separate struct
 * from ViewModel because there is no day or event list here, just a
 * link-state word and two status flags. See ui/screen.h::screen_render_pairing. */
struct PairingViewModel {
  const char *date_label;   // spine text, same meaning as ViewModel::date_label
  const char *badge;        // "PAIRING" / "OFF" / "CONNECTED" / "NO BT"
  const char *mode_flag;    // fixed: "BLUETOOTH"
  const char *source_flag;  // the phone's stored name, or "NO DEVICE"
};

}  // namespace ui

#endif  // UI_VIEW_MODEL_H
