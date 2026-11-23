#include "HardwareSerial.h"
#include "app/nav.h"
#include "app/panel.h"
#include "app/record.h"
#include "data/ble_source.h"
#include "data/registry.h"
#include "data/source.h"
#include "model/date.h"
#include "model/event.h"
#include "model/pairing.h"
#include "platform/ble.h"
#include "platform/clock.h"
#include "platform/persist.h"
#include "ui/view_model.h"
#include <cstdint>
#include <stdio.h>

namespace app {

namespace {

// Events for the day being shown.
model::EventList g_events;

// True when g_events holds real fetched events, not a pending miss.
bool g_have_data;

// Day physically on the panel.
model::Date g_shown_day;

// Signature of the event list on the panel.
uint32_t g_shown_sig;

// Fingerprint of the non-chrome content on the panel.
uint32_t g_shown_content;

// Cache-only button-wake view; suppresses the OFFLINE badge.
bool g_radio_parked;

// Scratch buffer for the date spine label, reused on every paint.
char g_date_buf[32];

// Note overlay body: transcript or a short captured-duration line.
char g_note_body[168];

// Last-shown BLE link state on the pairing screen.
platform::BleLinkState g_shown_pairing_state = platform::BleLinkState::Down;

// Last-shown pairing_open, compared against nav.
bool g_shown_pairing_open;

// Phone source started: fetches complete in the background.
bool g_async;

// Interactive paint budget: try the LVGL lock briefly, retry next tick.
constexpr int32_t kPaintTryLockMs = 5;

bool link_healthy() { return data::ble_source_link_healthy(); }

uint32_t mix_u32(uint32_t h, uint32_t v) {
  for (int i = 0; i < 4; i++) {
    h = (h ^ (uint8_t)(v >> (i * 8))) * 16777619u;
  }
  return h;
}

uint32_t mix_str(uint32_t h, const char *s) {
  h = mix_u32(h, s == nullptr ? 0u : 1u);
  if (s == nullptr)
    return h;
  for (; *s != '\0'; s++)
    h = (h ^ (uint8_t)*s) * 16777619u;
  return mix_u32(h, 0u);
}

/* What the resting image is made of, excluding the status-bar chrome (axis hint
 * and calendar name). Day/source are in the fingerprint as well as stored
 * separately so a mismatch is always caught. */
uint32_t content_fingerprint(const NavState &nav, const model::Window &win,
                             int current, const char *placeholder,
                             const char *badge) {
  uint32_t h = 2166136261u;
  h = mix_u32(h, (uint32_t)nav.source_index);
  h = mix_u32(h, (uint32_t)nav.day.year);
  h = mix_u32(h, (uint32_t)nav.day.month);
  h = mix_u32(h, (uint32_t)nav.day.day);
  h = mix_u32(h, model::event_list_signature(g_events));
  h = mix_u32(h, (uint32_t)win.start);
  h = mix_u32(h, (uint32_t)win.count);
  h = mix_u32(h, (uint32_t)win.earlier);
  h = mix_u32(h, (uint32_t)win.later);
  h = mix_u32(h, (uint32_t)current);
  h = mix_str(h, placeholder);
  return mix_str(h, badge);
}

// Bad-news badge for the source flag, or nullptr when nothing is wrong.
// A parked cache-only view skips OFFLINE because its data is real.
const char *status_badge(const NavState &nav, data::CalendarSource *src,
                         bool have_data) {
  const data::FetchState st = src->fetchState(nav.day);
  if (!have_data && st == data::FetchState::Pending)
    return "SYNC";
  // A missing phone is an OFFLINE problem, and it fixes itself once the phone
  // syncs again.
  if (!g_radio_parked && !link_healthy())
    return "OFFLINE";
  return nullptr;
}

// Now-in-minutes when viewing today, else -1.
int now_min_for(const model::Date &day) {
  platform::Now now = platform::clock_now();
  return model::date_equal(now.date, day) ? now.minutes : -1;
}

model::PairingLink to_model_link(platform::BleLinkState s) {
  switch (s) {
  case platform::BleLinkState::Down:
    return model::PairingLink::Down;
  case platform::BleLinkState::Advertising:
    return model::PairingLink::Advertising;
  case platform::BleLinkState::Connected:
    return model::PairingLink::Connected;
  case platform::BleLinkState::Bonded:
    return model::PairingLink::Bonded;
  }
  return model::PairingLink::Down;
}

// Draw the Bluetooth pairing screen.
bool paint_pairing(const NavState &nav, int32_t lock_ms) {
  const platform::BleLinkState state = platform::ble_link_state();
  const model::PairingViewModel pm = model::pairing_view(
      nav.pairing_open, to_model_link(state), data::ble_source_phone_name());

  ui::PairingViewModel vm;
  vm.date_label =
      model::date_spine_label(nav.day, g_date_buf, sizeof(g_date_buf));
  vm.badge = pm.badge;
  vm.mode_flag = "BLUETOOTH";
  vm.source_flag = pm.phone_name;

  if (!panel_render_pairing(vm, lock_ms))
    return false;
  g_shown_pairing_state = state;
  return true;
}

} // namespace

// Allow background fetches; off = cache only.
void view_set_async(bool on) { g_async = on; }

uint32_t view_shown_content_hash() { return g_shown_content; }

// Push pairing_open to BLE and record it as shown.
void view_apply_pairing_open(const NavState &nav) {
  platform::ble_set_pairing_open(nav.pairing_open);
  g_shown_pairing_open = nav.pairing_open;
};

// build the ViewModel for nav's day and draw it; false if the panel lock was
// busy
bool view_paint(const NavState &nav, int32_t lock_ms, bool resting) {
  ui::ViewModel vm;
  vm.date_label =
      model::date_spine_label(nav.day, g_date_buf, sizeof(g_date_buf));

  // A note overlay wins over every calendar page. record_busy() holds sleep off
  // for its whole lifetime, so this can never be the image we leave.
  const ui::NoteStage stage = record_ui_state();
  vm.note_stage = stage;
  if (stage != ui::NoteStage::None) {
    vm.note_seconds_max = 10;
    if (stage == ui::NoteStage::Transcribing) {
      const uint32_t ms = record_note_duration_ms();
      snprintf(g_note_body, sizeof(g_note_body), "%lu.%luS CAPTURED",
               (unsigned long)(ms / 1000), (unsigned long)((ms % 1000) / 100));
      vm.note_body = g_note_body;
    } else if (stage == ui::NoteStage::Transcript ||
               stage == ui::NoteStage::Error) {
      snprintf(g_note_body, sizeof(g_note_body), "%s", record_transcript());
      vm.note_body = g_note_body;
    }
    return panel_render(vm, lock_ms);
  }

  if (!resting && nav.axis == Axis::Pairing)
    return paint_pairing(nav, lock_ms);

  data::CalendarSource *src = data::source_at((size_t)nav.source_index);
  if (src == nullptr)
    return true; // nothing paintable; don't retry forever

  const int cur = model::current_index(g_events, now_min_for(nav.day));
  const model::Window win = model::window_for(g_events, cur, nav.scroll);

  const char *badge = status_badge(nav, src, g_have_data);
  const char *placeholder =
      (!g_have_data && src->fetchState(nav.day) == data::FetchState::Pending)
          ? "SYNCING..."
          : nullptr;
  const uint32_t content =
      content_fingerprint(nav, win, cur, placeholder, badge);
  const uint32_t sig = model::event_list_signature(g_events);

  // nullptr omits the flag. Resting keeps only a badge; awake falls back to the
  // calendar's own name when there's nothing to warn about.
  vm.source_name =
      (badge != nullptr) ? badge : (resting ? nullptr : src->name());
  vm.axis_hint = resting ? nullptr : axis_hint(nav.axis);
  vm.events = g_events.items;
  vm.window = win;
  vm.current_index = cur;
  vm.placeholder = placeholder;

  if (!panel_render(vm, lock_ms))
    return false;

  g_shown_day = nav.day;
  g_shown_sig = sig;
  g_shown_content = content;
  // Only cache days we have: persisting the empty placeholder would seed a
  // confident "nothing on" for a day never fetched.
  if (g_have_data) {
    platform::persist_save_offline_day((uint8_t)nav.source_index, g_shown_day,
                                       g_events);
  }
  // The painted day/calendar are what a wake resumes.
  platform::persist_set_active_cal((uint8_t)nav.source_index);
  platform::persist_set_active_day(nav.day);
  return true;
}

// paint the queued repaint if the panel is free; clears the dirty flag
void view_paint_if_dirty(const NavState &nav) {
  if (!panel_dirty())
    return;
  if (view_paint(nav, kPaintTryLockMs, false))
    panel_clear_dirty();
}

// button-wake fast path: draw the viewed day from disk, no radio
bool view_render_from_cache(const NavState &nav) {
  if (!platform::persist_load_offline_day((uint8_t)nav.source_index, nav.day,
                                          g_events)) {
    return false; // day not cached - caller falls back to a full fetch
  }

  g_radio_parked = true;
  g_have_data = true;

  view_paint(nav, kBlockingLockMs, false);
  Serial.println("[power] button wake: cache render");
  return true;
}

// cold-boot/timer-wake render that may fetch inline
void view_render_sync_blocking(const NavState &nav) {
  data::CalendarSource *src = data::source_at((size_t)nav.source_index);
  if (src == nullptr)
    return;

  g_have_data = src->peekDay(nav.day, g_events);
  if (!g_have_data) {
    // BLE can't fetch inline: this registers a request and returns what we hold.
    g_have_data = src->fetchDay(nav.day, g_events);
  }
  view_paint(nav, kBlockingLockMs, false);
}

// load nav's day into g_events; queue a background fetch on a miss
void view_sync(const NavState &nav, bool force) {
  data::CalendarSource *src = data::source_at((size_t)nav.source_index);
  if (src == nullptr)
    return;

  g_have_data = src->peekDay(nav.day, g_events);
  if (!g_have_data)
    g_events.clear(); // peek clears on a miss; be explicit

  if (!g_async)
    return;
  if (g_have_data && !force)
    return; // fresh enough, and nobody asked

  // We're about to spend radio on this, so the badge should stop claiming the
  // deliberate power-saving park - the fetch task un-parks the radio for real.
  g_radio_parked = false;
  src->request(nav.day, force);
}

// if the day we're viewing just fetched, repaint it
void view_poll_arrival(const NavState &nav) {
  if (!g_async)
    return;
  data::CalendarSource *src = data::source_at((size_t)nav.source_index);
  if (src == nullptr)
    return;

  model::EventList tmp; // ~1.5KB on the loop task's 16KB stack
  if (!src->peekDay(nav.day, tmp))
    return; // still a miss; nothing to repaint until it lands
  const uint32_t sig = model::event_list_signature(tmp);
  if (g_have_data && model::date_equal(g_shown_day, nav.day) &&
      sig == g_shown_sig) {
    return;
  }
  model::event_list_copy(g_events, tmp);
  g_have_data = true;
  panel_mark_dirty();
}

// live source/scroll limits for nav_apply to clamp against
NavBounds view_make_bounds(const NavState &nav) {
  NavBounds b;
  b.source_count = (int)data::source_count();
  const int cur = model::current_index(g_events, now_min_for(nav.day));
  model::scroll_bounds(g_events, cur, &b.scroll_lo, &b.scroll_hi);
  return b;
}

// sync pairing state to BLE and report whether the screen needs a repaint
bool view_pairing_poll(const NavState &nav) {
  bool dirty = false;
  if (nav.pairing_open != g_shown_pairing_open) {
    platform::ble_set_pairing_open(nav.pairing_open);
    g_shown_pairing_open = nav.pairing_open;
    dirty = true;
  }
  if (platform::ble_link_state() != g_shown_pairing_state)
    dirty = true;
  return dirty;
}

} // namespace app
