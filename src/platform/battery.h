#ifndef PLATFORM_BATTERY_H
#define PLATFORM_BATTERY_H

namespace platform {

/* The battery voltage sense. Net BAT_ADC is wired to GP0 (ADC1 channel 0) behind
 * a 2:1 divider (206k/206k), so the pad sees half the cell voltage; this module
 * reads that channel with curve-fitting calibration and scales back up. Mirrors
 * the vendor 01_ADC_Test, wrapped behind our own interface.
 *
 * We deliberately expose only millivolts, not a percentage: the only consumers
 * are the low-battery thresholds in app/, and a LiPo's voltage->charge curve is
 * too non-linear for an honest % without a lookup table we don't need yet.
 *
 * Best-effort: if the ADC never comes up, reads return -1 and callers treat that
 * as "unknown" (no false low-battery trip). */

/* Bring the ADC + calibration up once (idempotent). Returns true if usable. */
bool battery_init();

/* Current battery voltage in millivolts (already ×2 for the divider), or -1 if
 * the ADC is unavailable / the read failed. A single one-shot read; call it at a
 * slow cadence and let app/ smooth it. */
int battery_millivolts();

}  // namespace platform

#endif  // PLATFORM_BATTERY_H
