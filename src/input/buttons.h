#ifndef INPUT_BUTTONS_H
#define INPUT_BUTTONS_H

#include "input/intent.h"

namespace input {

/* The two physical buttons, turned into Intents. This is the only file that
 * knows about the OneButton library or the button GPIOs - swap the mapping here
 * and nothing else changes.
 *
 * Mapping:
 *   Button A  tap  -> Prev        Button A  hold -> CycleAxis
 *   Button B  tap  -> Next        Button B  hold (~500ms) -> RecordStart/Stop
 *   A + B     hold (~1.5s) -> PowerOff */
void buttons_init();

/* Poll the buttons; call frequently from the main loop (drives debouncing and
 * long-press timing). Detected gestures are queued as Intents. */
void buttons_poll();

/* Pop the next queued Intent into *out. Returns false if the queue is empty. */
bool buttons_next(Intent *out);

/* Forget any press in progress and discard queued Intents.
 *
 * Exists for the deep-sleep wake: the press that wakes the board is Button B
 * going LOW, and if it's still held when polling starts, its release reads as a
 * Next tap and the device wakes showing TOMORROW. A time window can't decide
 * this reliably - whether the press is still down when tick() first runs depends
 * on how long boot took - so the wake path calls this instead, which is exact. */
void buttons_reset();

/* Ignore the press that woke the board until both buttons are released. Safe to
 * call before the first buttons_poll(); the A+B chord stays live throughout. */
void buttons_suppress_current_press();

/* True while Button B (PWR) is physically held. Read directly so the record
 * task can stop capture without waiting for OneButton's polling. */
bool pwr_pressed();

/* True when NEITHER button has anything in progress - nothing down, no click
 * waiting to see if a second one follows, no hold being timed.
 *
 * The gate on light sleep. Gesture recognition is polling-based: a hold is "still
 * down N milliseconds later", which the library can only conclude by being ticked
 * repeatedly, so stopping the CPU mid-gesture would turn a hold into a tap or lose
 * it entirely. Once both buttons are idle there is nothing to time and sleeping is
 * safe - the press that ends the sleep is itself the wake source. */
bool buttons_idle();

}  // namespace input

#endif  // INPUT_BUTTONS_H
