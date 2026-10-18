#ifndef PLATFORM_SLEEP_H
#define PLATFORM_SLEEP_H

#include <stdint.h>

namespace platform {

/* Deep sleep - the heart of running for days on a 400mAh cell. Between glances the
 * C6 drops to ~1mA (vs ~30mA awake), and the e-paper holds its image
 * with no power, so the calendar stays readable while the board sleeps.
 *
 * IMPORTANT: on the C6, deep-sleep wake is a full REBOOT (setup() runs again;
 * normal RAM is lost, only RTC memory survives - see platform/persist). This seam
 * just (a) tells you why you woke and (b) puts the board back to sleep.
 *
 * Wake sources we arm:
 *   - Button B (PWR, GPIO2): the ONLY button that can wake deep sleep on this
 *     chip - deep-sleep GPIO wake needs an LP IO (GPIO0..7), and Button A is
 *     GPIO9 (HP domain, can't). So B is the "wake" button; once awake both
 *     buttons work normally for the activity window.
 *   - Timer: the periodic sync / battery-guard heartbeat. */

enum class WakeCause {
  ColdBoot,  // power-on / after a true power-off: RTC state is empty
  Timer,     // the periodic sync heartbeat fired
  Button,    // Button B (GPIO2) was pressed
};

/* Why this boot happened. Reads the wake cause latched by the last deep sleep;
 * ColdBoot when there was no deep sleep (fresh power-up). Call once, early. */
WakeCause sleep_wake_cause();

/* Enter deep sleep for up to `seconds`, also wakeable by a Button B press. Arms
 * the timer + GPIO wake, then stops the CPU. DOES NOT RETURN - the board wakes by
 * rebooting into setup(). Draw drops to ~1mA until a wake source fires. */
void sleep_enter_deep(uint32_t seconds);

/* Manual light sleep (`esp_light_sleep_start`) for up to `max_ms`, woken early by
 * either button. Returns actual sleep duration in ms.
 *
 * Automatic light sleep (`esp_pm_configure`) requires `CONFIG_PM_ENABLE` and
 * `CONFIG_FREERTOS_USE_TICKLESS_IDLE`, neither of which is enabled in the
 * prebuilt ESP32-C6 Arduino sdkconfig.
 *
 * Callers must ensure no panel flush, I2S DMA transfer, or BLE activity is in
 * flight (see app::power_idle_light_sleep), and must use `millis()` (`esp_timer`)
 * rather than FreeRTOS ticks for wall-time comparisons across light sleep. */
uint32_t sleep_light(uint32_t max_ms);

}  // namespace platform

#endif  // PLATFORM_SLEEP_H
