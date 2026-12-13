#pragma once

#include <stdint.h>

#include "ui/view_model.h"

namespace app {

// How long a paint that MUST land waits for the LVGL lock: boot, timer wake,
// and the shutdown splash.
constexpr int32_t kBlockingLockMs = 10000;

// Draw a view onto the panel. Returns false if the lock wasn't free in time.
bool panel_render(const ui::ViewModel &vm, int32_t lock_ms);
bool panel_render_pairing(const ui::PairingViewModel &vm, int32_t lock_ms);

// Shutdown splash: show a message and wait until it's actually on the glass.
void panel_show_message(const char *msg);

// Ask for a repaint; it happens later, once the panel is free.
void panel_mark_dirty();
// True when a repaint is still queued.
bool panel_dirty();
// Call once a queued repaint has been drawn.
void panel_clear_dirty();
// True when no repaint is queued and no panel write is still in flight.
bool panel_idle();
// Block until the last panel write has physically finished. True when the glass
// is settled (including the case where no write was pending).
bool panel_wait_for_flush();
}  // namespace app
