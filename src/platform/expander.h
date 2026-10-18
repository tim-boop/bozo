#ifndef PLATFORM_EXPANDER_H
#define PLATFORM_EXPANDER_H

#include <stdint.h>

namespace platform {

/* The board's single TCA9554 I2C IO-expander, behind one owner.
 *
 * Two unrelated features share this chip: the audio path drives EXIO0/1/3 high
 * to power the amp rails, and the status LED lives on EXIO4. The esp_io_expander
 * driver keeps a CACHED shadow of the 8-bit output register, so if two
 * independently-opened handles each wrote "their" pin, one would clobber the
 * other's bits from its stale shadow - a stray EXIO4 write could cut the amp
 * power. So there is exactly one handle here, opened once, and every set goes
 * through it under a mutex. Both audio_init() and the LED call these.
 *
 * Best-effort: if the chip never comes up the calls are no-ops (return false) -
 * a dead expander must not take the display down. Pin masks use bit k = EXIOk;
 * use EXPANDER_PIN(k) to build them. */

constexpr uint32_t EXPANDER_PIN(uint8_t k) { return 1u << k; }

/* Bring the expander up once (idempotent). Returns true if it's usable. */
bool expander_init();

/* Configure the masked pins as outputs. */
bool expander_set_dir_output(uint32_t pin_mask);

/* Drive the masked pins to `level` (0/1). Serialised with all other access. */
bool expander_set_level(uint32_t pin_mask, int level);

}  // namespace platform

#endif  // PLATFORM_EXPANDER_H
