#include "ui/widgets/spine.h"

#include "ui/lv_util.h"
#include "ui/theme.h"

namespace ui {

/* A black rounded card down the left edge, with the date on a single line
 * rotated 270deg about its own centre. A centre pivot keeps the drawn (rotated)
 * text centred on the same point as the un-rotated label, so we place it by
 * aligning that centre over the card's centre-line without measuring the text.
 * 2700 (0.1deg units, clockwise) puts the start of the text at the bottom,
 * reading upward. */
void build_spine(lv_obj_t *parent, const char *date_label) {
  const int center_x = SPINE_MARGIN + SPINE_THICKNESS / 2;

  /* Top stays at SPINE_MARGIN; the bottom is pulled down to the status-bar
   * baseline (STATUSBAR_MARGIN_V from the panel edge) so the card ends on the
   * same row as the status flags rather than a few pixels short. */
  const int card_h = PANEL_HEIGHT - SPINE_MARGIN - STATUSBAR_MARGIN_V;

  lv_obj_t *card = bare_container(parent);
  lv_obj_set_size(card, SPINE_THICKNESS, card_h);
  lv_obj_set_style_bg_color(card, lv_color_black(), 0);
  lv_obj_set_style_bg_opa(card, LV_OPA_COVER, 0);
  lv_obj_set_style_radius(card, NOW_RADIUS, 0);
  lv_obj_align(card, LV_ALIGN_TOP_LEFT, SPINE_MARGIN, SPINE_MARGIN);

  lv_obj_t *date = label(parent, date_label, UI_FONT, lv_color_white());
  lv_obj_set_style_text_letter_space(date, 1, 0);

  /* Keep the rotated date centred on the (now slightly lower) card centre. */
  const int card_center_dy = (SPINE_MARGIN - STATUSBAR_MARGIN_V) / 2;
  lv_obj_set_style_transform_pivot_x(date, LV_PCT(50), 0);
  lv_obj_set_style_transform_pivot_y(date, LV_PCT(50), 0);
  lv_obj_set_style_transform_rotation(date, 2700, 0);
  lv_obj_align(date, LV_ALIGN_CENTER, -(PANEL_WIDTH / 2 - center_x), card_center_dy);
}

}  // namespace ui
