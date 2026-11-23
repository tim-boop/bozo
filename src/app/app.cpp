#include "app/app.h"

#include <Arduino.h>
#include <esp_task_wdt.h>

#include "app/nav.h"
#include "app/panel.h"
#include "app/power.h"
#include "app/power_ledger.h"
#include "app/record.h"
#include "app/view.h"
#include "data/ble_source.h"
#include "data/note_link.h"
#include "data/registry.h"
#include "data/source.h"
#include "input/buttons.h"
#include "model/date.h"
#include "model/event.h"
#include "platform/audio.h"
#include "platform/battery.h"
#include "platform/ble.h"
#include "platform/clock.h"
#include "platform/hal.h"
#include "platform/led.h"
#include "platform/persist.h"
#include "platform/power.h"
#include "platform/sleep.h"

namespace app {

namespace {

NavState g_nav;

// Ignore nav intents briefly after a button wake; auto-expires.
constexpr uint32_t kWakeSwallowMs = 700;
uint32_t g_ignore_intents_until_ms = 0;

constexpr uint32_t kPanelReadyMs = 1500;
constexpr int kPanelAttempts = 3;

// Short by design: an error retry, not a heartbeat (hazards.md #13).
constexpr uint32_t kPanelFaultSleepSec = 60;

// Cap a run of partial refreshes; a timer wake already does a full base refresh.
constexpr uint8_t kMaxWarmWakes = 12;

// True when both retained copies agree on a resting image safe to reuse after
// sleep; any reset, fault or mismatch forces a cold init.
bool can_wake_warm(const platform::WakeCause cause,
                   platform::PanelState *rtc) {
  if (cause != platform::WakeCause::Button)
    return false;
  // A panel that only answered after a retry may have lost its RAM; do not
  // trust the old image.
  if (platform::power_panel_faulted())
    return false;
  if (!platform::persist_panel_state(rtc) || !rtc->valid)
    return false;
  if (rtc->warm_wakes >= kMaxWarmWakes) {
    Serial.println("[panel] warm-wake budget spent - full refresh");
    return false;
  }
  platform::PanelState nvs;
  if (!platform::persist_panel_restore(&nvs) || !nvs.valid)
    return false;
  return nvs.content_hash == rtc->content_hash &&
         nvs.source_index == rtc->source_index &&
         model::date_equal(nvs.day, rtc->day);
}

// Never call hal_init_*() on an unresponsive panel (hazards.md #2); a dead panel
// is deep-slept to retry, not initialised. Returns true if the warm path ran.
bool bring_up_panel(const platform::WakeCause cause) {
  bool ready = platform::hal_panel_wait_ready(kPanelReadyMs);
  for (int attempt = 1; !ready && attempt <= kPanelAttempts; ++attempt) {
    Serial.printf("[panel] BUSY never went idle (attempt %d/%d)\n", attempt,
                  kPanelAttempts);
    platform::power_note_panel_fault();
    // No rail cycle: the rail stays powered through sleep, and cycling a live
    // panel over a possibly-broken I2C bus can make things worse.
    ready = platform::hal_panel_wait_ready(kPanelReadyMs);
  }

  if (!ready) {
    platform::persist_panel_invalidate();
    Serial.printf(
        "[panel] UNRESPONSIVE after %d attempts - NOT initialising the "
        "display (the vendored BUSY wait would hang forever). Deep "
        "sleeping %us to retry.\n",
        kPanelAttempts, (unsigned)kPanelFaultSleepSec);
    // Flush and close the note before the CPU stops; otherwise the FAT file is
    // left half-written for the whole retry window.
    record_stop();
    Serial.flush();
    delay(50);
    platform::sleep_enter_deep(kPanelFaultSleepSec); // never returns
  }

  if (platform::power_panel_faulted()) {
    Serial.println(
        "[panel] came up only after a retry - worth watching, though the "
        "panel rail is powered through sleep regardless");
  }

  platform::PanelState rtc;
  if (can_wake_warm(cause, &rtc)) {
    rtc.warm_wakes = (uint8_t)(rtc.warm_wakes + 1);
    platform::persist_set_panel_state(rtc);
    platform::hal_init_warm();
    return true;
  }

  // A full init clears the glass, so any old resting-image claim is dead.
  platform::persist_panel_invalidate();
  platform::hal_init_cold();
  return false;
}

// Armed at end of begin() so bring-up can't trip it; 30s because panel writes
// exceed the core's 5s default, with idle starvation expected (mask = 0).
constexpr uint32_t kWdtTimeoutMs = 30000;

void watchdog_arm() {
  esp_task_wdt_config_t cfg = {};
  cfg.timeout_ms = kWdtTimeoutMs;
  cfg.idle_core_mask = 0;
  cfg.trigger_panic = true;
  const esp_err_t err = esp_task_wdt_reconfigure(&cfg);
  if (err != ESP_OK) {
    Serial.printf("[wdt] reconfigure failed (%d) - loop watchdog NOT armed\n",
                  err);
    return;
  }
  if (esp_task_wdt_add(nullptr) != ESP_OK) {
    Serial.println("[wdt] could not subscribe the loop task");
    return;
  }
  Serial.printf("[wdt] loop watchdog armed at %ums\n", (unsigned)kWdtTimeoutMs);
}

} // namespace

void begin() {
  const uint32_t t_begin = millis();
  const platform::WakeCause cause = platform::sleep_wake_cause();

  // Must precede hal_init_cold()/warm(): power_init() raises the panel rails,
  // and the vendored driver's BUSY wait has no timeout, so the wrong order hangs.
  if (!platform::power_init()) {
    Serial.println(
        "[power] RAIL BRING-UP FAILED (TCA9554 over I2C) - the panel and "
        "audio rails may be unpowered");
  }
  const uint32_t t_power = millis();

#ifdef CAL_RAIL_PROBE
  // Bench experiment; blocks ~50s. See platform/power.h.
  platform::power_rail_probe();
#endif

  // Buttons and LED must be ready before the panel: a wake-to-record hold has
  // to open the mic before the slow refresh.
  platform::led_init();
  platform::battery_init();
  input::buttons_init();

  const bool record_first =
      cause == platform::WakeCause::Button && input::pwr_pressed();
  uint32_t t_audio = millis();
  if (record_first) {
    platform::audio_init(/*self_test=*/false);
    t_audio = millis();
    if (!record_start()) Serial.println("[record] wake capture did not start");
    input::buttons_suppress_current_press();
  }

  const bool warm_panel = bring_up_panel(cause);
  const uint32_t t_panel = millis();

  // Best-effort; must not block the display.
  if (!record_first) {
    platform::audio_init();
    t_audio = millis();
  }

  data::registry_init();

  // A true power-off resets the internal RTC; restore the last synced epoch from
  // flash so the first paint shows the right day - the phone corrects it later.
  uint32_t saved_epoch = 0;
  if (platform::clock_epoch() == 0 &&
      platform::persist_load_clock(&saved_epoch)) {
    platform::clock_adopt_epoch(saved_epoch);
    Serial.printf("[clock] restored epoch %lu from flash\n",
                  (unsigned long)saved_epoch);
  }

  // Before BLE/first paint so boot's own cost is measured; the only window into
  // sleep behaviour on a board with no serial.
  ledger_begin(cause);

  g_nav = nav_init(platform::clock_now().date);
  g_nav.pairing_open = (data::ble_source_phone_name() == nullptr);
  view_apply_pairing_open(g_nav);
  // A deep-sleep wake is a fresh boot, so restore the last view; clamp the
  // calendar since a reflash can shrink source_count() under the saved index.
  const uint8_t saved_cal = platform::persist_active_cal();
  if (saved_cal < data::source_count())
    g_nav.source_index = (int)saved_cal;
  model::Date saved_day;
  if (cause != platform::WakeCause::ColdBoot &&
      platform::persist_active_day(&saved_day))
    g_nav.day = saved_day;

  power_boot_reading(cause); // may power_shutdown() on a dead cell

  // Button wake on battery: cache-only fast path (no radio). Cold boot / a wake
  // with the viewed day uncached / plugged-in: full bring-up.
  bool rendered = false;
  if (cause == platform::WakeCause::Button && !power_on_usb()) {
    rendered = view_render_from_cache(g_nav);
    // Seed the live cache from the persisted viewed day +/-1 so paging is an
    // instant cache hit.
    if (rendered) {
      if (data::CalendarSource *src =
              data::source_at((size_t)g_nav.source_index)) {
        model::EventList tmp;
        for (int off = -1; off <= 1; ++off) {
          const model::Date d = model::date_add_days(g_nav.day, off);
          if (platform::persist_load_offline_day((uint8_t)g_nav.source_index, d,
                                                 tmp)) {
            src->seed(d, tmp);
          }
        }
      }
    }
  }
  if (!rendered) {
    // Days from NVS, clock from phone: immediate paint, no boot SYNC flash.
    view_render_sync_blocking(g_nav);
  }
  const uint32_t t_paint = millis();
  Serial.printf(
      "[boot] cause=%s warm=%d power=%lums panel=%lums audio=%lums paint=%lums "
      "flushes=%lu\n",
      cause == platform::WakeCause::Button      ? "BUTTON"
      : cause == platform::WakeCause::Timer     ? "TIMER"
                                                : "COLD",
      (int)warm_panel, (unsigned long)(t_power - t_begin),
      (unsigned long)(t_panel - t_begin), (unsigned long)(t_audio - t_begin),
      (unsigned long)(t_paint - t_begin),
      (unsigned long)platform::hal_flush_count());

  // Background fetch keeps paging non-blocking; prefill on USB only - warming
  // days nobody asked for drains the battery and blocks deep sleep.
  data::source_at((size_t)g_nav.source_index)->start(power_on_usb());
  view_set_async(true);

  // Discard the wake press before tick() polls, or its release reads as a tap;
  // the window is only a backstop. A record-first wake keeps its hold alive via
  // buttons_suppress_current_press() instead.
  if (cause == platform::WakeCause::Button) {
    if (!record_first) input::buttons_reset();
    g_ignore_intents_until_ms = millis() + kWakeSwallowMs;
  }

  power_note_activity();

  ledger_report("boot");

  // Everything slow is behind us; a stall from here is a fault.
  watchdog_arm();
}

void tick() {
  esp_task_wdt_reset();
  input::buttons_poll();

  const int prev_source = g_nav.source_index;
  bool changed = false;
  input::Intent it;
  while (input::buttons_next(&it)) {
    // PowerOff is not a nav step - intercept it before the pure state machine
    // (and never swallow it - it's a deliberate long hold, not the wake press).
    if (it == input::Intent::PowerOff) {
      record_stop();
      power_shutdown("OFF");
      return; // on battery we never get here; on USB just stop this tick
    }
    // Reading a transcript, either button dismisses it instead of navigating.
    // PowerOff is still deliberate enough to win (handled above).
    if (record_ui_state() == ui::NoteStage::Transcript &&
        it != input::Intent::RecordStop) {
      record_dismiss_ui();
      power_note_activity();
      continue;
    }
    if (it == input::Intent::RecordStart) {
      if (record_start()) panel_mark_dirty();
      power_note_activity();
      power_set_interactive(true);
      continue;
    }
    if (it == input::Intent::RecordStop) {
      record_stop();
      panel_mark_dirty();
      power_note_activity();
      continue;
    }
    // The overlay owns the screen until its own state machine ends it; calendar
    // navigation would only queue a repaint of the same note card.
    if (record_ui_state() != ui::NoteStage::None)
      continue;
    if (millis() < g_ignore_intents_until_ms)
      continue;
    if (nav_apply(g_nav, it, view_make_bounds(g_nav)))
      changed = true;
  }
  if (changed) {
    power_note_activity();
    power_set_interactive(true);
    platform::audio_play_click();
    view_sync(g_nav, /*force=*/g_nav.source_index != prev_source);
    panel_mark_dirty();
  }

  data::ble_source_tick(power_ble_status(g_nav));

  data::NoteTranscript transcript;
  if (data::note_link_take_transcript(&transcript)) {
    record_set_transcript(transcript.text, transcript.status);
    power_note_activity();
  }

  // Keyed on traffic, not connection: a phone that silently went away would
  // otherwise hold the board awake until the cell was flat.
  if (millis() - platform::ble_last_activity_ms() < 3000u)
    power_note_activity();

  const bool note_active = record_ui_state() != ui::NoteStage::None;

  if (g_nav.axis == Axis::Pairing && !note_active) {
    // Hold the idle timer open on the pairing axis.
    power_note_activity();
    if (view_pairing_poll(g_nav))
      panel_mark_dirty();
  }

  // An arriving fetch is not a user interaction, so this must not re-arm the
  // activity window; deliberately not gated on `changed`. It also must not
  // repaint over a note card that is deliberately static on e-paper.
  if (!note_active)
    view_poll_arrival(g_nav);

  // A sync can shrink the window; don't leave the axis on EVT.
  if (!note_active && nav_settle(g_nav, view_make_bounds(g_nav)))
    panel_mark_dirty();

  // The one place the interactive path touches LVGL; last, so a burst of
  // presses collapses into one refresh at the day the user actually reached.
  view_paint_if_dirty(g_nav);

  record_tick(); // finalises the note at 10s while B is still held
  power_battery_tick();
  platform::led_tick();
  ledger_tick();

  if (power_should_sleep(g_nav))
    power_go_to_sleep(g_nav);

  // Still inside the window, but idle: light-sleep the gap. Last in the tick,
  // so it only ever happens once every other piece of work has had its turn.
  power_idle_light_sleep(g_nav);
}

} // namespace app
