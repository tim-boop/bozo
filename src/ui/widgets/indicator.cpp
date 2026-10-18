#include "ui/widgets/indicator.h"

#include "ui/lv_util.h"
#include "ui/theme.h"

namespace ui {

void build_indicator(lv_obj_t *parent, const char *text) {
  lv_obj_t *lbl = label(parent, text, SUMMARY_FONT, lv_color_black());
  lv_obj_set_width(lbl, LV_PCT(100));
  lv_obj_set_height(lbl, SUMMARY_ROW_HEIGHT);
  lv_obj_set_style_text_letter_space(lbl, 1, 0);
}

}  // namespace ui
