#ifndef INPUT_INTENT_H
#define INPUT_INTENT_H

namespace input {

/* What a button press means, independent of which physical button produced it.
 * The buttons layer emits these; the nav state machine consumes them. Their
 * effect depends on the active nav axis (see app/nav.h):
 *   Prev/Next        -> step backward/forward along the active axis
 *   CycleAxis        -> switch which axis the buttons drive
 *   RecordStart/Stop -> open/close the voice-note capture stream
 *   PowerOff         -> request a clean shutdown; NOT a nav step. app/ intercepts
 *                       this one before the nav state machine ever sees it (nav
 *                       stays pure), renders an "OFF" splash and cuts the rail. */
enum class Intent {
  Prev,
  Next,
  CycleAxis,
  RecordStart,
  RecordStop,
  PowerOff,
};

}  // namespace input

#endif  // INPUT_INTENT_H
