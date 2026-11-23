#ifndef PLATFORM_LED_H
#define PLATFORM_LED_H

namespace platform {

/* Green status LED on EXIO4 of the TCA9554 expander.
 *
 * Used strictly as a low-battery indicator (a short 40ms blip every 5s when
 * low; dark otherwise). Connectivity is shown via the on-screen OFFLINE badge
 * so the LED draws nothing during normal operation.
 *
 * Driven through platform/expander; non-fatal no-op if the expander is absent. */

/* Claim EXIO4 as an output. Call once, after expander_init(). */
void led_init();

/* Flag low battery. While set, led_tick() shows the periodic low-battery flash;
 * while clear the LED is held dark. Cheap (state only). */
void led_set_low_battery(bool low);

/* Recording indicator: a steady 4 Hz blink while `on`, dark when off. Takes
 * precedence over the low-battery blip so capture feedback is unambiguous. */
void led_set_recording(bool on);

/* Transient confirmations: 600ms solid pulse after a note is saved, or a fast
 * 1s blink when capture failed. */
void led_signal_saved();
void led_signal_error();

/* Drive the LED: dark when the battery is fine, a single short flash on the
 * low-battery cadence otherwise. Call frequently from the run loop (it
 * self-throttles I2C writes). */
void led_tick();

}  // namespace platform

#endif  // PLATFORM_LED_H
