#include "ui/widgets/badge.h"

#include "ui/lv_util.h"
#include "ui/theme.h"

namespace ui {

lv_obj_t *build_badge(lv_obj_t *parent, const char *text) {
  lv_obj_t *badge = bare_container(parent);
  lv_obj_set_width(badge, LV_SIZE_CONTENT);
  lv_obj_set_height(badge, LV_SIZE_CONTENT);
  lv_obj_set_style_bg_color(badge, lv_color_black(), 0);
  lv_obj_set_style_bg_opa(badge, LV_OPA_COVER, 0);
  lv_obj_set_style_radius(badge, BADGE_RADIUS, 0);
  lv_obj_set_style_pad_hor(badge, BADGE_PAD_HOR, 0);
  lv_obj_set_style_pad_ver(badge, BADGE_PAD_VER, 0);

  lv_obj_t *lbl = label(badge, text, BADGE_FONT, lv_color_white());
  lv_obj_set_style_text_letter_space(lbl, 1, 0);
  return badge;
}

}  // namespace ui
