#ifndef UI_WIDGETS_BADGE_H
#define UI_WIDGETS_BADGE_H

#include "lvgl.h"

namespace ui {

/* A centred inverted badge: a black rounded block sized to its text, with a
 * white uppercase label - the pairing screen's one-word link status. `text`
 * is drawn verbatim (already uppercase from model/), unlike the statusbar
 * flags, which uppercase arbitrary user data themselves. */
lv_obj_t *build_badge(lv_obj_t *parent, const char *text);

}  // namespace ui

#endif  // UI_WIDGETS_BADGE_H
