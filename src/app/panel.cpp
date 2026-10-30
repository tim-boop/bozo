#include "app/panel.h"
#include "app/power_ledger.h"
#include "platform/hal.h"
#include "platform/port_lvgl.h"
#include "ui/screen.h"
#include <Arduino.h>
#include <stdint.h>

namespace app {

namespace {

// Flush count sampled when the current paint was requested.
uint32_t g_paint_flush_mark;

// A write may still be in flight; sleep/rail-cut must wait for it first.
bool g_paint_pending;

// A repaint is queued; rapid presses collapse into one.
bool g_view_dirty;

// Lock + sample the flush mark INSIDE the lock. One place, one invariant.
bool begin_write(int32_t lock_ms) {
  if (!Lvgl_lock(lock_ms))
    return false;
  g_paint_flush_mark = platform::hal_flush_count();
  return true;
}

void end_write() {
  Lvgl_unlock();
  g_paint_pending = true;
  ledger_note_paint();
}

} // namespace

bool panel_render(const ui::ViewModel &vm, int32_t lock_ms) {
  if (!begin_write(lock_ms))
    return false;
  ui::screen_render(vm);
  end_write();
  return true;
}

bool panel_render_pairing(const ui::PairingViewModel &vm, int32_t lock_ms) {
  if (!begin_write(lock_ms))
    return false;
  ui::screen_render_pairing(vm);
  end_write();
  return true;
}

void panel_show_message(const char *msg) {
  if (begin_write(kBlockingLockMs)) {
    ui::screen_message(msg);
    end_write();
  }
  panel_wait_for_flush();
  panel_clear_dirty();
}

void panel_mark_dirty() { g_view_dirty = true; }

bool panel_dirty() { return g_view_dirty; }

void panel_clear_dirty() { g_view_dirty = false; }

// True when nothing is queued and no panel write is still in flight. Also the
// gate on light sleep: stopping mid-write leaves a torn image on the panel.
bool panel_idle() {
  if (g_paint_pending && platform::hal_flush_count() != g_paint_flush_mark) {
    g_paint_pending = false;
  }
  return !g_paint_pending && !g_view_dirty;
}

// Block until the last paint has physically reached the glass. Call before
// anything that stops the CPU (sleep, rail cut), or a half-drawn image is left.
bool panel_wait_for_flush() {
  if (!g_paint_pending)
    return true;
  const bool settled = platform::hal_wait_for_flush(g_paint_flush_mark, 4000);
  if (!settled)
    Serial.println("[ui] panel write did not settle in 4s - sleeping anyway");
  g_paint_pending = false;
  return settled;
}
} // namespace app
