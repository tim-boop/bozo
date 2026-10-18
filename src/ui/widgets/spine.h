#ifndef UI_WIDGETS_SPINE_H
#define UI_WIDGETS_SPINE_H

#include "lvgl.h"

namespace ui {

/* The vertical masthead down the left edge: a black rounded card with the date
 * rotated 270deg so it reads bottom-to-top. `date_label` is the text to show. */
void build_spine(lv_obj_t *parent, const char *date_label);

}  // namespace ui

#endif  // UI_WIDGETS_SPINE_H
