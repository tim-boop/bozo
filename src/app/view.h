#pragma once

#include <stdint.h>

#include "app/nav.h"

namespace app {

// Allow background fetches; off = cache only.
void view_set_async(bool on);

// Push pairing_open to BLE and record it as shown.
void view_apply_pairing_open(const NavState &nav);

// Fingerprint of the content most recently put on the glass (or found already
// there), for platform::PanelState when going to sleep.
uint32_t view_shown_content_hash();

// build the ViewModel for nav's day and draw it; false if the panel lock was
// busy
bool view_paint(const NavState &nav, int32_t lock_ms, bool resting);

// paint the queued repaint if the panel is free; clears the dirty flag
void view_paint_if_dirty(const NavState &nav);

// button-wake fast path: draw the viewed day from disk, no radio
bool view_render_from_cache(const NavState &nav);

// cold-boot/timer-wake render that may fetch inline
void view_render_sync_blocking(const NavState &nav);

// load nav's day into g_events; queue a background fetch on a miss
void view_sync(const NavState &nav, bool force);

// if the day we're viewing just fetched, repaint it
void view_poll_arrival(const NavState &nav);

// live source/scroll limits for nav_apply to clamp against
NavBounds view_make_bounds(const NavState &nav);

// sync pairing state to BLE and report whether the screen needs a repaint
bool view_pairing_poll(const NavState &nav);

}  // namespace app
