#ifndef UI_SCREEN_H
#define UI_SCREEN_H

#include "ui/view_model.h"

namespace ui {

/* Draw the whole calendar screen for `vm` on the active LVGL display, replacing
 * whatever was there. Call while holding the LVGL lock (see app/). This is the
 * only entry point ui/ exposes; everything else here is a private widget. */
void screen_render(const ViewModel &vm);

/* The BLE build's pairing screen: spine + a centred link-state badge +
 * statusbar, in place of the calendar view - there is no day or event list
 * to draw. Also under the LVGL lock. */
void screen_render_pairing(const PairingViewModel &vm);

/* Replace the screen with a single centred message (e.g. "OFF" on shutdown, or a
 * low-battery notice). Also under the LVGL lock. Kept trivial - no ViewModel -
 * because it's only ever a terminal splash before the board powers down. */
void screen_message(const char *text);

}  // namespace ui

#endif  // UI_SCREEN_H
