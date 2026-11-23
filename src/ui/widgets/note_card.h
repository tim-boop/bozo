#ifndef UI_WIDGETS_NOTE_CARD_H
#define UI_WIDGETS_NOTE_CARD_H

#include "lvgl.h"
#include "ui/view_model.h"

namespace ui {

/* Draw the voice-note overlay in the content column. The caller keeps the
 * spine; this widget owns everything to its right. */
void build_note_card(lv_obj_t *parent, const ViewModel &vm);

}  // namespace ui

#endif  // UI_WIDGETS_NOTE_CARD_H
