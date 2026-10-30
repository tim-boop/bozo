#ifndef PLATFORM_POWER_H
#define PLATFORM_POWER_H

namespace platform {

/* Board power rails gated by the TCA9554 IO expander:
 *   - EXIO5 (BAT_Control / VBAT_PWR): battery latch; must be driven HIGH on boot
 *     so the board stays powered after the PWR button is released.
 *   - EXIO0 (panel), EXIO1 (audio), EXIO3 (spare): peripheral rails.
 *
 * All access goes through platform/expander so rail writes are serialised with
 * the LED on EXIO4. */

/* Initialise the expander, latch EXIO5 HIGH, and raise peripheral rails.
 * Must run before either panel init so the panel is powered before BUSY is polled. */
bool power_init();

/* Park EXIO1 (audio) and EXIO3 (spare) low before deep sleep (~8mA standby
 * reduction). EXIO5 (battery latch) and EXIO0 (panel rail) stay HIGH: the
 * SSD1681 is already microamp-class after hal_panel_sleep(), and keeping EXIO0
 * up avoids any I2C dependency on the display wake path. */
void power_rails_off();

/* Diagnostic flag recording whether the panel needed a retry on this boot. */
void power_note_panel_fault();
bool power_panel_faulted();

#ifdef CAL_RAIL_PROBE
/* Bench harness (-D CAL_RAIL_PROBE): holds EXIO1 + EXIO3 low for ~30s while
 * scanning I2C once a second to verify bus and codec health across rail cuts. */
void power_rail_probe();
#endif

/* Cut the battery rail (EXIO5 low) -> the board powers off on battery. On USB the
 * rail is held by USB so this is effectively a no-op until USB is removed. Used for
 * the long-press-PWR shutdown and the critical-battery auto-off. */
void power_off();

}  // namespace platform

#endif  // PLATFORM_POWER_H
