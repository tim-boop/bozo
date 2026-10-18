#include "ui/widgets/statusbar.h"

#include <ctype.h>

#include "ui/lv_util.h"
#include "ui/theme.h"

namespace ui {

namespace {

/* Keep the apex one pixel inside the flag's edge: a vertex sitting exactly on
 * the clip boundary loses its tip pixel and the point looks clipped flat. */
constexpr int32_t kApexInset = 1;

/* Each flag is a SINGLE object: the black body rectangle is a child, and the
 * triangular nib is drawn in a strip of padding reserved on the nib side (so
 * the nib stays inside the flag's own clip bounds - no clipping). The triangle
 * base is anchored to the body's ACTUAL laid-out edge pixel (queried at draw
 * time), and its base column coincides with the body's edge column so the two
 * black shapes are exactly flush - no gap, no visible overlap. The base spans
 * the body's full height, so the join is a clean vertical edge that tapers out
 * to the point. */
void draw_nib(lv_event_t *e, bool point_right) {
  lv_obj_t *flag = lv_event_get_target_obj(e);
  lv_obj_t *body = lv_obj_get_child(flag, 0);
  if (body == nullptr) return;

  lv_area_t r;
  lv_obj_get_coords(body, &r);  // exact pixels of the black rectangle
  const int32_t mid_y = (r.y1 + r.y2) / 2;

  lv_draw_triangle_dsc_t dsc;
  lv_draw_triangle_dsc_init(&dsc);
  dsc.color = lv_color_black();
  dsc.opa = LV_OPA_COVER;

  if (point_right) {
    // base on the body's right edge column; apex ARROW_W to the right
    dsc.p[0].x = r.x2;  dsc.p[0].y = r.y1;
    dsc.p[1].x = r.x2;  dsc.p[1].y = r.y2;
    dsc.p[2].x = r.x2 + STATUSBAR_ARROW_W - kApexInset;  dsc.p[2].y = mid_y;
  } else {
    // base on the body's left edge column; apex ARROW_W to the left
    dsc.p[0].x = r.x1;  dsc.p[0].y = r.y1;
    dsc.p[1].x = r.x1;  dsc.p[1].y = r.y2;
    dsc.p[2].x = r.x1 - STATUSBAR_ARROW_W + kApexInset;  dsc.p[2].y = mid_y;
  }
  lv_draw_triangle(lv_event_get_layer(e), &dsc);
}

void nib_right_cb(lv_event_t *e) { draw_nib(e, true); }
void nib_left_cb(lv_event_t *e) { draw_nib(e, false); }

/* `max_w` 0 = grow freely; non-zero clamps the body and clips its label, so a
 * long calendar name can never push this flag over its neighbour. */
lv_obj_t *make_body(lv_obj_t *parent, const char *text, int32_t max_w) {
  lv_obj_t *body = bare_container(parent);
  lv_obj_set_height(body, STATUSBAR_SEG_H);
  lv_obj_set_width(body, LV_SIZE_CONTENT);
  if (max_w > 0) lv_obj_set_style_max_width(body, max_w, 0);
  lv_obj_set_style_bg_color(body, lv_color_black(), 0);
  lv_obj_set_style_bg_opa(body, LV_OPA_COVER, 0);
  lv_obj_set_style_pad_hor(body, STATUSBAR_PAD_H, 0);
  lv_obj_set_flex_flow(body, LV_FLEX_FLOW_ROW);
  lv_obj_set_flex_align(body, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                        LV_FLEX_ALIGN_CENTER);

  char upper[24];
  size_t i = 0;
  for (; text[i] != '\0' && i + 1 < sizeof(upper); i++) {
    upper[i] = (char)toupper((unsigned char)text[i]);
  }
  upper[i] = '\0';

  lv_obj_t *lbl = label(body, upper, STATUSBAR_FONT, lv_color_white());
  lv_obj_set_style_text_letter_space(lbl, 1, 0);
  // Clip rather than wrap or scroll: wrapping would break the one-line flag
  // height, and scrolling animates - which on a slow full-refresh e-paper panel
  // would mean a redraw storm for no benefit.
  if (max_w > 0) lv_label_set_long_mode(lbl, LV_LABEL_LONG_MODE_CLIP);
  return body;
}

/* A powerline flag sized to its text plus the nib. The nib lives in ARROW_W of
 * padding reserved on the nib side; the body sits in the remaining content area
 * (LVGL places the lone child at the content-area origin, i.e. inside the
 * padding). `nib_right` true -> [ BODY ]>   false -> <[ BODY ] */
lv_obj_t *build_flag(lv_obj_t *parent, const char *text, bool nib_right,
                     int32_t max_w = 0) {
  lv_obj_t *flag = bare_container(parent);
  lv_obj_set_height(flag, STATUSBAR_SEG_H);
  lv_obj_set_width(flag, LV_SIZE_CONTENT);
  // Clamp the outer flag too, not just the body: the nib padding is part of this
  // object's width, so bounding only the body would still let the flag overflow.
  if (max_w > 0) lv_obj_set_style_max_width(flag, max_w + STATUSBAR_ARROW_W, 0);
  if (nib_right) {
    lv_obj_set_style_pad_right(flag, STATUSBAR_ARROW_W, 0);
    lv_obj_add_event_cb(flag, nib_right_cb, LV_EVENT_DRAW_MAIN, nullptr);
  } else {
    lv_obj_set_style_pad_left(flag, STATUSBAR_ARROW_W, 0);
    lv_obj_add_event_cb(flag, nib_left_cb, LV_EVENT_DRAW_MAIN, nullptr);
  }

  make_body(flag, text, max_w);  // child 0 - the black rect the nib anchors to
  return flag;
}

}  // namespace

/* The mode flag anchors to the event titles' left margin; the source flag
 * anchors to the far right so its body's right edge lines up pixel-perfect with
 * the right edge of the time column (BODY_PAD_HOR in from the panel edge).
 *
 * Only the SOURCE flag is width-capped, because only it renders user data: the
 * calendar name arrives from the phone (see data/ble_source.h). The mode flag's
 * text is a fixed three-letter token from app/, so it can size freely.
 *
 * A nullptr simply skips its flag. Each is absolutely aligned to its own corner
 * rather than laid out in a shared row, so omitting one leaves the other exactly
 * where it was - which is what lets the resting view drop these without any row
 * of the event list above moving a pixel. */
void build_statusbar(lv_obj_t *parent, const char *mode, const char *source,
                     int32_t mode_max_w, int32_t src_max_w) {
  if (mode != nullptr) {
    lv_obj_t *mode_flag = build_flag(parent, mode, /*nib_right=*/true, mode_max_w);
    lv_obj_align(mode_flag, LV_ALIGN_BOTTOM_LEFT, LIST_LEFT + BODY_PAD_HOR,
                 -STATUSBAR_MARGIN_V);
  }

  if (source != nullptr) {
    lv_obj_t *source_flag =
        build_flag(parent, source, /*nib_right=*/false, src_max_w);
    lv_obj_align(source_flag, LV_ALIGN_BOTTOM_RIGHT, -BODY_PAD_HOR,
                 -STATUSBAR_MARGIN_V);
  }
}

}  // namespace ui
