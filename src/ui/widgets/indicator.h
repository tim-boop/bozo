#ifndef UI_WIDGETS_INDICATOR_H
#define UI_WIDGETS_INDICATOR_H

#include "lvgl.h"

namespace ui {

/* One short line standing in for events scrolled off the top or bottom,
 * e.g. "+3 EARLIER". `text` is the pre-formatted string. */
void build_indicator(lv_obj_t *parent, const char *text);

}  // namespace ui

#endif  // UI_WIDGETS_INDICATOR_H
