#include "ui/screen.h"

#include <stdio.h>

#include "lvgl.h"
#include "ui/lv_util.h"
#include "ui/theme.h"
#include "ui/widgets/badge.h"
#include "ui/widgets/event_row.h"
#include "ui/widgets/indicator.h"
#include "ui/widgets/note_card.h"
#include "ui/widgets/spine.h"
#include "ui/widgets/statusbar.h"

namespace ui {

namespace {

void build_event_list(lv_obj_t *parent, const ViewModel &vm) {
  lv_obj_t *list = bare_container(parent);
  lv_obj_set_size(list, PANEL_WIDTH - LIST_LEFT, PANEL_HEIGHT - STATUSBAR_AREA_H);
  lv_obj_align(list, LV_ALIGN_TOP_RIGHT, 0, 0);
  lv_obj_set_style_pad_hor(list, BODY_PAD_HOR, 0);
  lv_obj_set_style_pad_ver(list, BODY_PAD_VER, 0);
  lv_obj_set_flex_flow(list, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_flex_align(list, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START,
                        LV_FLEX_ALIGN_START);
  lv_obj_set_style_pad_row(list, ROW_GAP, 0);

  // Stands in for the whole list, so it can't collide with the overflow
  // indicators - an empty window has neither.
  if (vm.placeholder != nullptr && vm.window.count == 0) {
    build_indicator(list, vm.placeholder);
    return;
  }

  char summary[24];
  if (vm.window.earlier > 0) {
    snprintf(summary, sizeof(summary), "+%u EARLIER", (unsigned)vm.window.earlier);
    build_indicator(list, summary);
  }

  const size_t end = vm.window.start + vm.window.count;
  for (size_t i = vm.window.start; i < end; i++) {
    if ((int)i == vm.current_index) {
      build_now_row(list, &vm.events[i]);
    } else {
      build_event_row(list, &vm.events[i]);
    }
  }

  if (vm.window.later > 0) {
    snprintf(summary, sizeof(summary), "+%u LATER", (unsigned)vm.window.later);
    build_indicator(list, summary);
  }
}

}  // namespace

void screen_render(const ViewModel &vm) {
  lv_obj_t *scr = lv_screen_active();
  lv_obj_clean(scr);  // drop the previous render's objects
  lv_obj_remove_style_all(scr);
  lv_obj_set_style_bg_color(scr, lv_color_white(), 0);
  lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);
  lv_obj_set_style_pad_all(scr, 0, 0);
  lv_obj_clear_flag(scr, LV_OBJ_FLAG_SCROLLABLE);

  if (vm.note_stage != NoteStage::None) {
    build_note_card(scr, vm);
  } else {
    build_event_list(scr, vm);
    build_statusbar(scr, vm.axis_hint, vm.source_name);
  }
  // The spine sits on top in both modes, so recording/transcript views keep
  // their date context even though the event list is gone.
  build_spine(scr, vm.date_label);
}

void screen_render_pairing(const PairingViewModel &vm) {
  lv_obj_t *scr = lv_screen_active();
  lv_obj_clean(scr);
  lv_obj_remove_style_all(scr);
  lv_obj_set_style_bg_color(scr, lv_color_white(), 0);
  lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);
  lv_obj_set_style_pad_all(scr, 0, 0);
  lv_obj_clear_flag(scr, LV_OBJ_FLAG_SCROLLABLE);

  // Same content-area geometry as the calendar view's event list, so the
  // badge centres in the space to the right of the spine and above the
  // statusbar rather than the whole panel.
  lv_obj_t *area = bare_container(scr);
  lv_obj_set_size(area, PANEL_WIDTH - LIST_LEFT, PANEL_HEIGHT - STATUSBAR_AREA_H);
  lv_obj_align(area, LV_ALIGN_TOP_RIGHT, 0, 0);
  lv_obj_t *badge = build_badge(area, vm.badge);
  lv_obj_center(badge);

  build_spine(scr, vm.date_label);
  build_statusbar(scr, vm.mode_flag, vm.source_flag,
                  STATUSBAR_PAIR_MODE_BODY_MAX_W, STATUSBAR_PAIR_SRC_MAX_W);
}

void screen_message(const char *text) {
  lv_obj_t *scr = lv_screen_active();
  lv_obj_clean(scr);
  lv_obj_remove_style_all(scr);
  lv_obj_set_style_bg_color(scr, lv_color_white(), 0);
  lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);
  lv_obj_set_style_pad_all(scr, 0, 0);
  lv_obj_clear_flag(scr, LV_OBJ_FLAG_SCROLLABLE);

  lv_obj_t *lbl = label(scr, text, UI_FONT, lv_color_black());
  lv_obj_center(lbl);
}

}  // namespace ui
