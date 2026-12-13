#ifndef PLATFORM_PERSIST_H
#define PLATFORM_PERSIST_H

#include <stdint.h>

#include "model/date.h"
#include "model/event.h"

namespace platform {

/* RTC-slow-RAM state that survives deep sleep but not a true power-off: the
 * paging cache, active view, flags, ledger counters and a validated panel
 * fingerprint. A magic word rejects uninitialised or stale layouts. */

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
 * the viewed day and seed +/-1. */
bool persist_load_offline_day(uint8_t cal, const model::Date &date,
                              model::EventList &out);

/* The calendar and day being viewed when we slept, so a wake resumes them
 * instead of reverting to calendar 1 / today. `persist_valid()` false (cold
 * boot or a true power-off) means no view to resume; the caller keeps today.
 * The calendar falls back to 0. */
uint8_t persist_active_cal();
void persist_set_active_cal(uint8_t cal);
bool persist_active_day(model::Date *out);
void persist_set_active_day(const model::Date &day);

/* The low-battery flag carried across sleeps (false if no valid state). */
bool persist_batt_low();
void persist_set_batt_low(bool low);

/* What the panel was left showing when the board went to sleep. `content_hash`
 * is a fingerprint of the resting image's non-chrome content (day, source,
 * events, window, badge), not a copy of the frame. `warm_wakes` counts warm
 * wakes since the last full base refresh and bounds the ghosting cadence. */
struct PanelState {
  uint32_t content_hash;
  model::Date day;
  uint8_t source_index;
  uint8_t warm_wakes;
  bool valid;
};

/* Read/write the retained panel state. false means there is no usable RTC state
 * (cold boot or a reset), so the caller must cold-init and paint. */
bool persist_panel_state(PanelState *out);
void persist_set_panel_state(const PanelState &state);

/* Invalidate the flag in RTC (when it is initialised) and remove any "valid"
 * claim from the NVS mirror, so a reset cannot later trust a stale image. */
void persist_panel_invalidate();

/* NVS-backed copy of `PanelState`, refreshed on the way into sleep. Used to
 * corroborate the RTC flag before trusting it on a warm wake. */
void persist_panel_backup(const PanelState &state);
bool persist_panel_restore(PanelState *out);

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

}  // namespace platform

#endif  // PLATFORM_PERSIST_H
