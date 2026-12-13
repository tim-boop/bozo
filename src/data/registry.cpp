#include "data/registry.h"

#include "data/ble_source.h"
#include "data/mock_source.h"

namespace data {

namespace {

/* How long a cached day stays fresh. TODAY expires fast so edits you make
 * elsewhere show within minutes (it rides the 15-min background poll / hourly
 * timer wake). OTHER days expire slowly - past/future days rarely change, so
 * revisiting one is an instant hit rather than a re-fetch. */
constexpr uint32_t kCacheTtlTodaySeconds = 300;        // 5 min
constexpr uint32_t kCacheTtlOtherSeconds = 6u * 3600;  // 6 h

/* Static storage - the sources live for the whole program, no allocation.
 *
 * Calendars are NUMBERED SLOTS. Everything that distinguishes them (name, which
 * calendar they mirror) arrives from the phone, so the firmware holds no names
 * or credentials of its own. Slot 1 is index 0, so a cold boot lands there. */

#ifdef CAL_MOCK_SOURCE

/* Build flag: replace BOTH calendars with in-firmware fakes, so UI and
 * navigation work can be built and flashed on a board with no phone at all.
 * source_count() stays 2, so nothing about the nav model differs from a real
 * build. */
MockSource g_cal1("Personal", MockProfile::Personal);
MockSource g_cal2("Work", MockProfile::Work);
CalendarSource *g_sources[] = {&g_cal1, &g_cal2};

#else

BleSource g_cal1(0);
BleSource g_cal2(1);
CalendarSource *g_sources[] = {&g_cal1, &g_cal2};

#endif  // CAL_MOCK_SOURCE

constexpr size_t kSourceCount = sizeof(g_sources) / sizeof(g_sources[0]);

}  // namespace

/* The mock sources need no setup; the BLE ones need the radio. */
void registry_init() {
#ifndef CAL_MOCK_SOURCE
  /* Restore both slots from NVS and bring the radio up. Done here rather than
   * in app::begin() because this file is the one place that decides which
   * concrete sources exist, so it is also the place that knows they need a
   * radio. app/ still owns the tick and the shutdown, because those are policy
   * (see data/ble_source.h).
   *
   * Best-effort: a controller that will not start leaves the device running
   * from whatever it restored, which on this build is the whole point of
   * persisting. */
  ble_source_begin("bozo");
#endif
}

size_t source_count() { return kSourceCount; }

CalendarSource *source_at(size_t index) {
  if (index >= kSourceCount) return nullptr;
  return g_sources[index];
}

}  // namespace data
