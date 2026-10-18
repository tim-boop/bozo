#ifndef UI_LV_UTIL_H
#define UI_LV_UTIL_H

#include "lvgl.h"

namespace ui {

/* Tiny shared helpers so every widget builds LVGL objects the same way. These
 * are the only place raw lv_obj boilerplate is repeated. */

/* A style-less, transparent, non-scrolling container - the neutral building
 * block for rows and cards (no border, radius, or padding until asked). */
lv_obj_t *bare_container(lv_obj_t *parent);

/* A zero-padding label with the given font and colour, text set immediately.
 * LVGL copies the text, so `text` need not outlive the call. */
lv_obj_t *label(lv_obj_t *parent, const char *text, const lv_font_t *font,
                lv_color_t color);

}  // namespace ui

#endif  // UI_LV_UTIL_H
