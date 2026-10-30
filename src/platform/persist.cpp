#include "platform/persist.h"

#include <esp_attr.h> // RTC_DATA_ATTR
#include <stdlib.h>   // abs
#include <string.h>   // strlen, memcpy

#include <Preferences.h> // NVS-backed ledger backup (see persist_power_backup)

namespace platform {

namespace {

// Bump whenever State layout changes so a wake after reflash invalidates stale RTC RAM.
constexpr uint32_t kMagic = 0xCA1E2DB2;

/* One dated day in the offline paging cache. Title pointers into `events.title_pool`
 * remain valid across deep sleep because `g_state` has a fixed RTC slow RAM address. */
struct DaySlot {
  uint8_t cal;
  model::Date date;
  model::EventList events;
  bool used;
};

struct State {
  uint32_t magic;
  DaySlot cache[3]; // offline paging cache: viewed day-1, day, day+1
  uint8_t active_cal;
  model::Date active_day;
  uint32_t last_sync;
  bool batt_low;
  PowerCounters power;
  PanelState panel;
};

RTC_DATA_ATTR State g_state;

/* Day difference for eviction (avoids depending on model/date's helper here).
 */
int days_between(const model::Date &a, const model::Date &b) {
  return abs(model::date_diff_days(a, b));
}

} // namespace

bool persist_valid() { return g_state.magic == kMagic; }

void persist_save_offline_day(uint8_t cal, const model::Date &date,
                              const model::EventList &events) {
  // Pick a slot: a matching (calendar, date) pair (refresh), else an unused
  // one, else the slot furthest in days from `date` (this save is the new
  // centre of interest). Slots stay SHARED between calendars rather than
  // partitioned - the budget is only three, and the day you're looking at
  // matters more than keeping a spare day for a calendar you're not on.
  DaySlot *target = nullptr;
  int victim_dist = -1;
  for (DaySlot &s : g_state.cache) {
    if (s.used && s.cal == cal && model::date_equal(s.date, date)) {
      target = &s;
      break;
    }
    if (!s.used) {
      target = &s;
      break;
    }
    const int dist = days_between(s.date, date);
    if (dist > victim_dist) {
      victim_dist = dist;
      target = &s;
    }
  }
  if (target == nullptr)
    return;

  target->cal = cal;
  target->date = date;
  // Copy INTO the RTC-RAM EventList, re-pointing pool titles to offsets inside
  // it (fixed address) so they survive the reboot on the next wake.
  model::event_list_copy(target->events, events);
  target->used = true;
  g_state.magic = kMagic; // any payload write marks the blob valid
}

bool persist_load_offline_day(uint8_t cal, const model::Date &date,
                              model::EventList &out) {
  if (!persist_valid())
    return false;
  for (const DaySlot &s : g_state.cache) {
    // Both keys must match. A date-only match belonging to another calendar is
    // a MISS, not a hit - serving it would paint one calendar's events under
    // another's name.
    if (s.used && s.cal == cal && model::date_equal(s.date, date)) {
      // event_list_copy re-points pool-backed titles into out's own title_pool,
      // so out is self-contained and safe to keep after this returns.
      model::event_list_copy(out, s.events);
      return true;
    }
  }
  return false;
}

uint8_t persist_active_cal() {
  return persist_valid() ? g_state.active_cal : 0;
}

void persist_set_active_cal(uint8_t cal) {
  g_state.active_cal = cal;
  g_state.magic = kMagic;
}

bool persist_active_day(model::Date *out) {
  if (!persist_valid() || out == nullptr)
    return false;
  *out = g_state.active_day;
  return true;
}

void persist_set_active_day(const model::Date &day) {
  g_state.active_day = day;
  g_state.magic = kMagic;
}

bool persist_batt_low() { return persist_valid() ? g_state.batt_low : false; }

void persist_set_batt_low(bool low) {
  g_state.batt_low = low;
  g_state.magic = kMagic; // a bare flag write still counts as valid state
}

bool persist_panel_state(PanelState *out) {
  if (!persist_valid() || out == nullptr)
    return false;
  *out = g_state.panel;
  return true;
}

void persist_set_panel_state(const PanelState &state) {
  g_state.panel = state;
  g_state.magic = kMagic;
}

void persist_panel_invalidate() {
  // Zero the field without touching the magic: on a cold boot the rest of the
  // struct may still be uninitialised, and a later power-counter write will
  // stamp the magic and legitimise whatever is here.
  g_state.panel = PanelState{};
  // Avoid a needless flash write when the mirror is already invalid; a stale
  // "valid" claim is the dangerous case.
  PanelState mirror;
  if (!persist_panel_restore(&mirror) || mirror.valid)
    persist_panel_backup(PanelState{});
}

bool persist_power(PowerCounters *out) {
  if (!persist_valid() || out == nullptr)
    return false;
  *out = g_state.power;
  return true;
}

void persist_set_power(const PowerCounters &counters) {
  g_state.power = counters;
  g_state.magic = kMagic;
}

/* NVS namespace/keys for the flash-backed snapshots. */
namespace {
constexpr char kPowerNs[] = "calpower";
constexpr char kPowerKey[] = "ledger";
constexpr char kClockKey[] = "clock";
constexpr char kPanelKey[] = "panel";

// Version the mirrored panel claim separately: NVS survives reflashes that bump
// the RTC magic, so a same-sized struct change must still be rejected.
constexpr uint32_t kPanelMirrorVersion = 1;
struct PanelMirror {
  uint32_t version;
  PanelState state;
};
} // namespace

void persist_power_backup(const PowerCounters &counters) {
  Preferences prefs;
  if (!prefs.begin(kPowerNs, /*readOnly=*/false))
    return;
  prefs.putBytes(kPowerKey, &counters, sizeof(counters));
  prefs.end();
}

bool persist_power_restore(PowerCounters *out) {
  if (out == nullptr)
    return false;
  Preferences prefs;
  if (!prefs.begin(kPowerNs, /*readOnly=*/true))
    return false;
  // A size mismatch means the struct changed under an old backup; treat it as
  // absent rather than reinterpreting bytes that meant something else.
  const bool ok = prefs.getBytesLength(kPowerKey) == sizeof(PowerCounters) &&
                  prefs.getBytes(kPowerKey, out, sizeof(PowerCounters)) ==
                      sizeof(PowerCounters);
  prefs.end();
  return ok;
}

void persist_panel_backup(const PanelState &state) {
  PanelMirror mirror{kPanelMirrorVersion, state};
  Preferences prefs;
  if (!prefs.begin(kPowerNs, /*readOnly=*/false))
    return;
  prefs.putBytes(kPanelKey, &mirror, sizeof(mirror));
  prefs.end();
}

bool persist_panel_restore(PanelState *out) {
  if (out == nullptr)
    return false;
  PanelMirror mirror{};
  Preferences prefs;
  if (!prefs.begin(kPowerNs, /*readOnly=*/true))
    return false;
  const bool ok = prefs.getBytesLength(kPanelKey) == sizeof(mirror) &&
                  prefs.getBytes(kPanelKey, &mirror, sizeof(mirror)) ==
                      sizeof(mirror);
  prefs.end();
  if (!ok || mirror.version != kPanelMirrorVersion)
    return false;
  *out = mirror.state;
  return true;
}

void persist_save_clock(uint32_t epoch) {
  // 0 is the "never synced" sentinel; persisting it would restore nothing and
  // only invite reading a cold boot as a real instant.
  if (epoch == 0)
    return;
  Preferences prefs;
  if (!prefs.begin(kPowerNs, /*readOnly=*/false))
    return;
  prefs.putUInt(kClockKey, epoch);
  prefs.end();
}

bool persist_load_clock(uint32_t *out) {
  if (out == nullptr)
    return false;
  Preferences prefs;
  if (!prefs.begin(kPowerNs, /*readOnly=*/true))
    return false;
  const uint32_t epoch = prefs.getUInt(kClockKey, 0);
  prefs.end();
  if (epoch == 0)
    return false;
  *out = epoch;
  return true;
}

} // namespace platform
