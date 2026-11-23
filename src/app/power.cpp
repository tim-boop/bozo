#include "app/power.h"
#include "HardwareSerial.h"
#include "app/nav.h"
#include "app/panel.h"
#include "app/power_ledger.h"
#include "app/record.h"
#include "app/view.h"
#include "data/ble_source.h"
#include "data/registry.h"
#include "esp32-hal.h"
#include "esp_task_wdt.h"
#include "input/buttons.h"
#include "platform/audio.h"
#include "platform/battery.h"
#include "platform/ble.h"
#include "platform/clock.h"
#include "platform/hal.h"
#include "platform/led.h"
#include "platform/persist.h"
#include "platform/power.h"
#include "version.h"
#include <stdint.h>

namespace app {

namespace {

// true when the cell is low (persisted across sleep)
bool g_low_batt = false;

// best guess the board is on mains/USB power
bool g_on_usb = true;

// millis() of the last battery sample (throttles reads)
uint32_t g_last_batt_ms = 0;

// last measured battery millivolts (-1 = not read yet)
int g_last_batt_mv = -1;

// millis() of last user/BLE activity (idle-timer base)
uint32_t g_last_activity_ms = 0;

// true for a user wake, false for a background sync
bool g_interactive = true;

// keep awake for this long after a human button press
constexpr uint32_t kActiveWindowMs = 15u * 1000u;

// max wait for a phone to connect during background sync
constexpr uint32_t kSyncWindowMs = 25u * 1000u;

// assume the sync is done after this long with no data frame
constexpr uint32_t kSyncQuietMs = 6u * 1000u;

// how long an outstanding fetch may hold off sleep
constexpr uint32_t kFetchGraceMs = 30u * 1000u;

// length of one light-sleep nap between idle polls
constexpr uint32_t kLightSleepMs = 200;

#ifdef CAL_SLEEP_TEST
constexpr uint32_t kSleepNormalSec = 60u;
constexpr uint32_t kSleepLowSec = 30u;
// sleep-test build only
constexpr uint32_t kSyncMinIntervalSec = 120u;
#else
constexpr uint32_t kSleepNormalSec = 60u * 60u;
constexpr uint32_t kSleepLowSec = 15u * 60u;
#endif

constexpr int kQuietStartMin = 23 * 60;   // 23:00
constexpr int kQuietEndMin = 6 * 60 + 30; // 06:30
constexpr uint32_t kSleepQuietSec = 3u * 60u * 60u;

// Added to a boundary wake so it never fires before the minute turns.
constexpr uint32_t kBoundaryWakeBufferSec = 30;

// How often the battery is sampled while awake.
constexpr uint32_t kBattReadIntervalMs = 30u * 1000u;
// warning trips here and clears at kBattWarnExitMv (hysteresis)
constexpr int kBattWarnEnterMv = 3450;
constexpr int kBattWarnExitMv = 3600;
// shut down cleanly before the cell hits its UVLO
constexpr int kBattCriticalMv = 3150;
// voltage backstop when USB enumeration is absent
constexpr int kUsbThresholdMv = 4250;

// Critical -> clean auto-off; otherwise update the low-battery hysteresis and
// the USB/on-mains inference. mv < 0 means no usable gauge.
void apply_battery_reading(int mv) {
  // USB enumeration is the primary "on mains" signal; voltage alone reads
  // "battery" while charging, so it's only a backup for dumb chargers.
  const bool usb_host = (bool)Serial;

  if (mv < 0) {
    // No usable gauge: trust enumeration alone. Latching on-mains was a
    // fail-open that disabled deep sleep forever (hazards.md 15).
    g_on_usb = usb_host;
    return;
  }
  if (!usb_host && mv <= kBattCriticalMv) {
    power_shutdown("BATTERY\nEMPTY"); // on battery: does not return
    return;
  }
  g_on_usb = usb_host || (mv >= kUsbThresholdMv);

#ifdef CAL_SLEEP_TEST
  // Dev only: pretend we're on battery to exercise the sleep paths over USB.
  g_on_usb = false;
#endif

  if (!g_low_batt && mv <= kBattWarnEnterMv)
    g_low_batt = true;
  else if (g_low_batt && mv >= kBattWarnExitMv)
    g_low_batt = false;
  platform::led_set_low_battery(g_low_batt);
  platform::persist_set_batt_low(g_low_batt); // carry the flag across sleeps
}

uint8_t battery_pct(int mv) {
  if (mv < 0)
    return 0;
  static const int kCurve[][2] = {{3300, 0},  {3500, 10}, {3650, 25},
                                  {3750, 45}, {3850, 65}, {3950, 80},
                                  {4050, 92}, {4200, 100}};
  constexpr int kPoints = (int)(sizeof(kCurve) / sizeof(kCurve[0]));
  if (mv <= kCurve[0][0])
    return 0;
  for (int i = 1; i < kPoints; i++) {
    if (mv < kCurve[i][0]) {
      const int span = kCurve[i][0] - kCurve[i - 1][0];
      const int rise = kCurve[i][1] - kCurve[i - 1][1];
      return (uint8_t)(kCurve[i - 1][1] +
                       (mv - kCurve[i - 1][0]) * rise / span);
    }
  }
  return 100;
}

bool in_quiet_hours() {
#ifdef CAL_SLEEP_TEST
  return false; // the compressed test cycle must not be swallowed by a 3h sleep
#else
  if (platform::clock_epoch() == 0)
    return false; // no real clock: never quiet
  const int m = platform::clock_now().minutes;
  return m >= kQuietStartMin || m < kQuietEndMin;
#endif
}

bool fetch_outstanding(const NavState &nav) {
  data::CalendarSource *src = data::source_at((size_t)nav.source_index);
  return src != nullptr && src->anyPending();
}

} // namespace

// first battery read at boot: seeds low-batt + interactive, logs the wake
void power_boot_reading(platform::WakeCause cause) {
  g_interactive = (cause != platform::WakeCause::Timer);
  g_low_batt = platform::persist_batt_low();
  const int boot_mv = platform::battery_millivolts();
  g_last_batt_mv = boot_mv;
  apply_battery_reading(g_last_batt_mv);
  g_last_batt_ms = millis();
  static const char *kCauseStr[] = {"COLD", "TIMER", "BUTTON"};
  Serial.printf("[power] wake=%s batt=%dmV usb=%d low=%d\n",
                kCauseStr[(int)cause], boot_mv, g_on_usb, g_low_batt);
}

// sample the battery on a slow cadence during the interactive loop
void power_battery_tick() {
  const uint32_t now = millis();
  if (now - g_last_batt_ms < kBattReadIntervalMs)
    return;
  g_last_batt_ms = now;
  const int mv = platform::battery_millivolts();
  g_last_batt_mv = mv;
  apply_battery_reading(mv);
  Serial.printf("[power] batt=%dmV usb=%d low=%d\n", mv, g_on_usb, g_low_batt);
}

// reset the idle timer; call on any user or BLE activity
void power_note_activity() { g_last_activity_ms = millis(); }

// mark whether this wake is user-driven (vs a background sync)
void power_set_interactive(bool on) { g_interactive = on; }

// true when the board believes it is on USB power
bool power_on_usb() { return g_on_usb; }

// on battery: has the idle window lapsed with nothing left to do?
bool power_should_sleep(const NavState &nav) {
  if (record_busy())
    return false;
  if (g_on_usb)
    return false;
  const uint32_t idle = millis() - g_last_activity_ms;
  uint32_t window = kActiveWindowMs;
  // A background wake ends when the exchange does, not when a timer says so.
  if (!g_interactive)
    window = platform::ble_connected() ? kSyncQuietMs : kSyncWindowMs;
  if (idle < window)
    return false;
  if (panel_dirty())
    return false;
  if (fetch_outstanding(nav) && idle < window + kFetchGraceMs)
    return false;
  return true;
}

/* Snapshot the viewed day +/-1, tell the phone, paint the resting image, wait
 * for the glass, then cut the rails and deep-sleep. Never returns on battery. */
void power_go_to_sleep(const NavState &nav) {
  model::EventList today_events;
  bool have_today = false;
  // Stop in-flight source work before the snapshot; the radio itself is torn
  // down after the final paint.
  if (data::CalendarSource *src = data::source_at((size_t)nav.source_index)) {
    src->stop();
    // Boundary scheduling always uses today, even when another day is on screen.
    // peekDay never touches the network.
    const model::Date today = platform::clock_now().date;
    model::EventList tmp;
    if (src->peekDay(today, tmp)) {
      model::event_list_copy(today_events, tmp);
      have_today = true;
    }
    // Wake resumes the viewed day, so cache around it for offline paging.
    for (int off = -1; off <= 1; ++off) {
      const model::Date d = model::date_add_days(nav.day, off);
      if (src->peekDay(d, tmp))
        platform::persist_save_offline_day((uint8_t)nav.source_index, d, tmp);
    }
  }
  platform::persist_set_batt_low(g_low_batt);
  platform::led_set_low_battery(false);
  platform::led_tick(); // physically drive the LED dark before we stop

  // Normal cadence, unless today's next event starts sooner so the highlight
  // advances on time. Quiet hours stretch it; a low battery opts out.
  const bool quiet = in_quiet_hours() && !g_low_batt;
  uint32_t sec =
      g_low_batt ? kSleepLowSec : (quiet ? kSleepQuietSec : kSleepNormalSec);
  if (have_today && !quiet) {
    const int now_min = platform::clock_now().minutes;
    const int next_min = model::next_boundary_after(today_events, now_min);
    if (next_min >= 0) {
      const uint32_t until_sec =
          (uint32_t)(next_min - now_min) * 60u + kBoundaryWakeBufferSec;
      if (until_sec < sec) {
        sec = until_sec;
      }
    }
  }

  // Say goodbye while the link is up, before the paint holds the message behind
  // the ~1.5s panel write. sec is final here; a zero clock stays 0, not 1970.
  {
    data::BleStatus s = power_ble_status(nav);
    s.state = data::BoardState::Sleeping;
    const uint32_t now_epoch = platform::clock_epoch();
    s.next_wake_epoch = (now_epoch == 0) ? 0 : now_epoch + sec;
    data::ble_source_send_sleeping(s);
  }

  // Blocking (-1) on purpose: no user is waiting and this last write MUST land
  // before the CPU stops.
  view_paint(nav, -1, /*resting=*/true);

  // Let the ~1.5s panel write land; stopping the CPU mid-write leaves it torn.
  const bool panel_settled = panel_wait_for_flush();

  // Only a settled glass is safe to reuse. Mirror the claim to NVS too: a reset
  // must not find a stale "valid" in flash.
  if (panel_settled) {
    platform::PanelState panel;
    if (!platform::persist_panel_state(&panel))
      panel = platform::PanelState{};
    panel.valid = true;
    panel.content_hash = view_shown_content_hash();
    panel.day = nav.day;
    panel.source_index = (uint8_t)nav.source_index;
    platform::persist_set_panel_state(panel);
    platform::persist_panel_backup(panel);
  } else {
    platform::persist_panel_invalidate();
  }

  // Park the panel's pins before cutting its rail, or we back-feed an
  // unpowered panel through its IO.
  platform::hal_panel_sleep();
  platform::audio_stop();

  // Radio LAST, always: a controller left up through deep sleep flattens the
  // cell and the ledger can't see it. Also flushes any late-arriving window.
  data::ble_source_end();
  platform::power_rails_off();

  // Record this session before the CPU stops; RAM accumulators don't survive.
  ledger_flush();
  ledger_report("presleep");

  // Unsubscribe as late as possible, so a wedge above is caught by the
  // watchdog.
  esp_task_wdt_delete(nullptr);

  Serial.printf("[power] deep sleep %us (low=%d interactive=%d idle=%lums) - "
                "USB serial drops now\n",
                (unsigned)sec, g_low_batt, (int)g_interactive,
                (unsigned long)(millis() - g_last_activity_ms));
  Serial.flush();
  delay(50); // let the line reach the host before the CPU stops
  platform::sleep_enter_deep(sec);
}

/* Nap in the idle gaps of an awake window (~1mA vs ~30mA spinning) while still
 * waking on either button. Every bail-out is something that breaks if the CPU
 * stops; see hazards.md 14b. */
void power_idle_light_sleep(const NavState &nav) {
  if (record_busy())
    return; // capture must keep the CPU running
  if (g_on_usb)
    return;
  if ((bool)Serial)
    return; // a host is watching the log
  // Light sleep stops the modem, so a napping board can't answer a CONNECT_IND;
  // bail whenever the radio is up.
  if (platform::ble_up())
    return;
  if (fetch_outstanding(nav))
    return; // it would only have to wake again
  if (!input::buttons_idle())
    return; // a gesture is being timed
  if (!panel_idle())
    return; // a write is on its way to the glass
  if (platform::audio_busy())
    return; // I2S DMA is mid-click

  ledger_note_light_sleep(platform::sleep_light(kLightSleepMs));
}

// show a splash, wait for the glass, then cut power; ends on battery
void power_shutdown(const char *msg) {
  if (record_busy()) record_stop();  // finalise before the rail is cut
  panel_show_message(msg);
  platform::persist_panel_invalidate(); // the glass is a splash, not resting
  ledger_flush(); // on battery the rail cut below ends execution
  platform::power_off();
}

// assemble the status struct the phone reads over BLE
data::BleStatus power_ble_status(const NavState &nav) {
  data::BleStatus s;
  s.battery_pct = battery_pct(g_last_batt_mv);
  s.on_usb = g_on_usb;
  // Inferred, not measured: no charge-status pin, so "on USB and above a
  // resting cell's voltage" is the strongest claim available.
  s.charging = g_on_usb && g_last_batt_mv >= kUsbThresholdMv;
  s.low = g_low_batt;
  s.cal_slot = nav.source_index;
  s.last_sync_epoch = data::ble_source_last_sync();
  s.fw_major = BOZO_VERSION_MAJOR;
  s.fw_minor = BOZO_VERSION_MINOR;
  s.fw_patch = BOZO_VERSION_PATCH;
  // Awake, so no next wake to quote; power_go_to_sleep() overrides this.
  s.state =
      g_interactive ? data::BoardState::Interactive : data::BoardState::Syncing;
  s.next_wake_epoch = 0;
  return s;
}
} // namespace app
