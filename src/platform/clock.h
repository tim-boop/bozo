#ifndef PLATFORM_CLOCK_H
#define PLATFORM_CLOCK_H

#include <stdint.h>

#include "model/date.h"

namespace platform {

/* The current wall-clock instant, split into a calendar date and minutes since
 * midnight. `minutes` feeds model::current_index() to pick the "NOW" event. */
struct Now {
  model::Date date;
  int minutes;  // 0..1439
};

/* Returns the current instant, read from the system clock
 * and retained across deep sleep by the ESP32 internal RTC). */
Now clock_now();

/* Set the wall clock and the local timezone from what the phone told us, and
 * remember the offset so a later boot can restore it (see clock_apply_tz).*/
void clock_set_from_phone(uint32_t epoch_utc, int tz_offset_min);

/* Adopt a known-good UTC instant without touching the timezone. Used to restore
 * the last saved instant on a cold boot, where the internal RTC has lost its
 * time; a zero or 1970-ish epoch is ignored. */
void clock_adopt_epoch(uint32_t epoch_utc);

/* The offset last set by clock_set_from_phone(), or INT_MIN if never. Persisted
 * by the caller (data/ble_source), not here - platform/clock owns no storage.
 */
int clock_tz_offset_min();

/* Apply a fixed UTC offset as the process timezone, without touching the clock.
 * Used on a wake to restore what the last sync established, before the first
 * clock_now(): a reboot clears the TZ env while the internal RTC keeps
 * counting, so without this the shown day flips near midnight. */
void clock_apply_offset(int tz_offset_min);

/* Seconds since the epoch, or 0 if the clock has never been synced.
 *
 * clock_now() is deliberately minute-granular and wraps at midnight, so it
 * can't express "how long since X". This can: the ESP32 internal RTC keeps
 * counting through deep sleep, so an epoch stamped before sleeping and compared
 * after a wake measures real elapsed time across reboots. The 0 sentinel
 * matters - a never-synced clock must not read as "1970, so ages ago". */
uint32_t clock_epoch();

}  // namespace platform

#endif  // PLATFORM_CLOCK_H
