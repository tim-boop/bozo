#ifndef PLATFORM_PERSIST_H
#define PLATFORM_PERSIST_H

#include <stdint.h>

#include "model/date.h"
#include "model/event.h"

namespace platform {

/* State retained across deep sleep in ESP32-C6 RTC slow memory (RTC_DATA_ATTR):
 *   - 3-day offline paging cache (today +/- 1), keyed by (calendar, date)
 *   - active calendar slot index
 *   - low-battery hysteresis flag
 *   - last radio sync timestamp
 *   - power-ledger counters (PowerCounters)
 *
 * Notice: there is no mirror of panel contents here. hal_init() reinitialises
 * the panel and writes a white base image on every boot (including deep-sleep
 * wakes), so every wake path must paint.
 *
 * RTC slow memory survives deep sleep but is zeroed on cold power-on; a magic
 * word guards against uninitialised reads. */

/* True if RTC state survived from before a deep sleep (magic intact). False on
 * a cold boot / after a true power-off, where the caller must fetch fresh. */
bool persist_valid();

/* Store `events` for (`cal`, `date`) into one of the 3 day-slots (replacing a
 * matching calendar+date, else an unused slot, else the slot furthest in days
 * from `date`). Keyed by both calendar and date so switching slots never serves
 * the other slot's events. */
void persist_save_offline_day(uint8_t cal, const model::Date &date,
                              const model::EventList &events);

/* Copy the stored events for (`cal`, `date`) into `out`; false (and `out`
 * untouched) if that calendar's day isn't held. Used on a button wake to render
 * today and seed +/-1. */
bool persist_load_offline_day(uint8_t cal, const model::Date &date,
                              model::EventList &out);

/* The calendar being viewed when we slept, so a wake resumes it instead of
 * silently reverting to calendar 1 overnight. 0 (the first calendar) when
 * there's no valid state, which is the right answer for a cold boot. */
uint8_t persist_active_cal();
void persist_set_active_cal(uint8_t cal);

/* The low-battery flag carried across sleeps (false if no valid state). */
bool persist_batt_low();
void persist_set_batt_low(bool low);

/* Power ledger counters retained across deep sleep (reporting lives in
 * app/power_ledger.h). Durations are monotonic ms: `light_ms` and `radio_ms`
 * overlap `awake_ms`; deep-sleep time is derived as `(elapsed - awake_ms)`. */
struct PowerCounters {
  uint32_t epoch_start;
  uint32_t boots;
  uint32_t wakes_cold;
  uint32_t wakes_timer;
  uint32_t wakes_button;
  uint32_t awake_ms;
  uint32_t light_ms;
  uint32_t radio_ms;
  uint32_t paints;
  // clock_epoch() when written to NVS backup (0 in live RAM).
  uint32_t saved_at;
};

/* Read/write the retained counters. persist_power() leaves *out untouched and
 * returns false when there's no valid state (cold boot), which the caller
 * should treat as "start a fresh ledger". */
bool persist_power(PowerCounters *out);
void persist_set_power(const PowerCounters &counters);

/* NVS-backed snapshot of PowerCounters, written once per sleep so diagnostics
 * survive a hard reset or flat battery. */
void persist_power_backup(const PowerCounters &counters);
bool persist_power_restore(PowerCounters *out);

/* FLASH-backed (NVS) last known wall-clock instant, so a cold boot - where the
 * internal RTC has lost its time - paints the right day before the phone syncs.
 * The stored instant cannot advance while off (it is the last time we knew, not
 * "now"), and 0 (never synced) is never written. */
void persist_save_clock(uint32_t epoch);
bool persist_load_clock(uint32_t *out);

} // namespace platform

#endif // PLATFORM_PERSIST_H
