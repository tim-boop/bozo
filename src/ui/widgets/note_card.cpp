#include "ui/widgets/note_card.h"

#include <stdio.h>

#include "ui/lv_util.h"
#include "ui/theme.h"
#include "ui/widgets/badge.h"

namespace ui {

namespace {

void build_header(lv_obj_t *parent, const char *text, bool dot) {
  lv_obj_t *row = bare_container(parent);
  lv_obj_set_size(row, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
  lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                        LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_column(row, NOTE_GAP, 0);

  if (dot) {
    lv_obj_t *mark = bare_container(row);
    lv_obj_set_size(mark, NOTE_DOT, NOTE_DOT);
    lv_obj_set_style_radius(mark, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(mark, lv_color_black(), 0);
    lv_obj_set_style_bg_opa(mark, LV_OPA_COVER, 0);
  }

  label(row, text, NOTE_HEADER_FONT, lv_color_black());
}

void build_waveform(lv_obj_t *parent) {
  static const uint8_t kHeights[] = {8, 18, 28, 30, 24, 15, 9};

  lv_obj_t *row = bare_container(parent);
  lv_obj_set_size(row, LV_SIZE_CONTENT, NOTE_WAVE_H);
  lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                        LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_column(row, NOTE_BAR_GAP, 0);

  for (size_t i = 0; i < sizeof(kHeights); ++i) {
    lv_obj_t *bar = bare_container(row);
    lv_obj_set_size(bar, NOTE_BAR_W, kHeights[i]);
    lv_obj_set_style_bg_color(bar, lv_color_black(), 0);
    lv_obj_set_style_bg_opa(bar, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(bar, NOTE_BAR_RADIUS, 0);
  }
}

void build_footer(lv_obj_t *parent, const char *text) {
  lv_obj_t *lbl = label(parent, text, NOTE_FOOT_FONT, lv_color_black());
  lv_obj_set_style_text_letter_space(lbl, 1, 0);
}

void build_body(lv_obj_t *parent, const char *text, bool wrap) {
  if (text == nullptr) return;
  lv_obj_t *body = label(parent, text, NOTE_BODY_FONT, lv_color_black());
  lv_obj_set_width(body, NOTE_BODY_W);
  if (wrap) {
    lv_obj_set_height(body, NOTE_BODY_H);
    lv_label_set_long_mode(body, LV_LABEL_LONG_DOT);
  }
  lv_obj_set_style_text_align(body, LV_TEXT_ALIGN_LEFT, 0);
  lv_obj_set_style_text_letter_space(body, 0, 0);
}

}  // namespace

void build_note_card(lv_obj_t *parent, const ViewModel &vm) {
  lv_obj_t *card = bare_container(parent);
  lv_obj_set_size(card, PANEL_WIDTH - LIST_LEFT, PANEL_HEIGHT);
  lv_obj_align(card, LV_ALIGN_TOP_RIGHT, 0, 0);
  lv_obj_set_style_pad_hor(card, BODY_PAD_HOR, 0);
  lv_obj_set_style_pad_ver(card, NOTE_PAD_VER, 0);
  lv_obj_set_flex_flow(card, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_flex_align(card, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                        LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_row(card, NOTE_GAP, 0);

  switch (vm.note_stage) {
    case NoteStage::Recording: {
      build_header(card, "LISTENING", true);
      build_waveform(card);
      char footer[24];
      snprintf(footer, sizeof(footer), "HOLD / %uS MAX", (unsigned)vm.note_seconds_max);
      build_footer(card, footer);
      break;
    }
    case NoteStage::Transcribing:
      build_header(card, "SENDING NOTE...", false);
      build_body(card, vm.note_body, false);
      build_footer(card, "WAITING FOR PHONE");
      break;
    case NoteStage::Transcript:
      build_header(card, "CAPTURED NOTE", false);
      build_body(card, vm.note_body, true);
      build_badge(card, "SAVED");
      break;
    case NoteStage::SavedOffline:
      build_header(card, "SAVED OFFLINE", false);
      build_footer(card, "QUEUED FOR SYNC");
      break;
    case NoteStage::Error:
      build_header(card, "NOTE SAVED", false);
      build_body(card, vm.note_body, false);
      build_badge(card, "SAVED");
      break;
    case NoteStage::None:
      break;
  }
}

}  // namespace ui
