#ifndef UI_WIDGETS_EVENT_ROW_H
#define UI_WIDGETS_EVENT_ROW_H

#include "lvgl.h"
#include "model/event.h"

namespace ui {

/* A plain event row: title on the left (ellipsized on overflow), small
 * start-time right-aligned in the fixed time column. */
void build_event_row(lv_obj_t *parent, const model::CalendarEvent *event);

/* The current event: the title gets an inverted black pill; the start time
 * trails on the right like every other row. */
void build_now_row(lv_obj_t *parent, const model::CalendarEvent *event);

}  // namespace ui

#endif  // UI_WIDGETS_EVENT_ROW_H
