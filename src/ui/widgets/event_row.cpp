#include "ui/widgets/event_row.h"

#include <ctype.h>
#include <stdio.h>

#include "ui/lv_util.h"
#include "ui/theme.h"

namespace ui {

namespace {

/* minutes-since-midnight -> compact 12-hour "9:00a" / "12:30p". */
void format_time12(int start_min, char *buf, size_t buf_len) {
  int h24 = (start_min / 60) % 24;
  int m = start_min % 60;
  char suffix = (h24 < 12) ? 'a' : 'p';
  int h12 = h24 % 12;
  if (h12 == 0) h12 = 12;
  snprintf(buf, buf_len, "%d:%02d%c", h12, m, suffix);
}

void to_upper_buf(char *dst, const char *src, size_t dst_len) {
  size_t i = 0;
  for (; src[i] != '\0' && i + 1 < dst_len; i++) {
    dst[i] = (char)toupper((unsigned char)src[i]);
  }
  dst[i] = '\0';
}

/* Small right-aligned time label filling the fixed time column. */
lv_obj_t *make_time_label(lv_obj_t *row, const model::CalendarEvent *event) {
  char buf[12];
  if (event->all_day) {
    snprintf(buf, sizeof(buf), "All day");
  } else {
    format_time12(event->start_min, buf, sizeof(buf));
  }
  lv_obj_t *lbl = label(row, buf, TIME_FONT, lv_color_black());
  lv_obj_set_width(lbl, TIME_COL_W);
  lv_obj_set_style_text_align(lbl, LV_TEXT_ALIGN_RIGHT, 0);
  return lbl;
}

lv_obj_t *make_row(lv_obj_t *parent, int height) {
  lv_obj_t *row = bare_container(parent);
  lv_obj_set_size(row, LV_PCT(100), height);
  lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER,
                        LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_column(row, TIME_TITLE_GAP, 0);
  return row;
}

}  // namespace

void build_event_row(lv_obj_t *parent, const model::CalendarEvent *event) {
  lv_obj_t *row = make_row(parent, ROW_HEIGHT);

  lv_obj_t *title = label(row, event->title, UI_FONT, lv_color_black());
  lv_label_set_long_mode(title, LV_LABEL_LONG_DOT);
  lv_obj_set_flex_grow(title, 1);
  lv_obj_set_height(title, ROW_HEIGHT);
  lv_obj_set_style_text_align(title, LV_TEXT_ALIGN_LEFT, 0);

  make_time_label(row, event);
}

void build_now_row(lv_obj_t *parent, const model::CalendarEvent *event) {
  lv_obj_t *row = make_row(parent, NOW_ROW_HEIGHT);

  lv_obj_t *pill = bare_container(row);
  lv_obj_set_height(pill, NOW_ROW_HEIGHT);
  lv_obj_set_flex_grow(pill, 1);
  lv_obj_set_style_bg_color(pill, lv_color_black(), 0);
  lv_obj_set_style_bg_opa(pill, LV_OPA_COVER, 0);
  lv_obj_set_style_radius(pill, NOW_RADIUS, 0);
  lv_obj_set_style_pad_hor(pill, NOW_PAD_HOR, 0);

  char upper[model::TITLE_MAX];
  to_upper_buf(upper, event->title, sizeof(upper));
  lv_obj_t *title = label(pill, upper, UI_FONT, lv_color_white());
  lv_label_set_long_mode(title, LV_LABEL_LONG_DOT);
  lv_obj_set_style_text_letter_space(title, 1, 0);
  lv_obj_set_width(title, LV_PCT(100));
  lv_obj_set_height(title, ROW_HEIGHT);
  lv_obj_align(title, LV_ALIGN_LEFT_MID, 0, 0);

  make_time_label(row, event);
}

}  // namespace ui
