#ifndef MODEL_DAY_H
#define MODEL_DAY_H

#include <stddef.h>

#include "model/event.h"

namespace model {

/* How many event rows the panel can show at once, and how many already-started
 * events to keep visible above the current one when the day overflows. These
 * are the windowing knobs; the UI's row budget in ui/theme.h must be able to
 * fit MAX_VISIBLE rows. */
constexpr size_t MAX_VISIBLE = 9;
constexpr int LEAD_PAST = 2;

/* `count` events starting at `start`,
 * `earlier`/`later` events hidden off the top/bottom (0 = none). */
struct Window {
  size_t start;
  size_t count;
  size_t earlier;
  size_t later;
};

/* Index of the event happening "now", or -1 if none. `now_min` is minutes since
 * midnight, or a negative value when the viewed day isn't today (so nothing is
 * current). The current event is the latest one that has already started. */
int current_index(const EventList &day, int now_min);

/* Minutes-since-midnight of the earliest event starting strictly after
 * `now_min`, or -1 if none. Lets a deep-sleeping device schedule an early wake
 * timed to the next event boundary, instead of only the hourly heartbeat. */
int next_boundary_after(const EventList &day, int now_min);

/* Where the window sits when nothing is manually scrolled: 0 for a short day,
 * otherwise a MAX_VISIBLE run keeping LEAD_PAST events above `current`, clamped
 * to the ends. `scroll` (from the Events nav axis) then shifts it. */
Window window_for(const EventList &day, int current, int scroll);

/* Valid range for the Events-axis scroll offset given the auto-centred base, so
 * the nav layer can clamp. When the day fits on screen both are 0. */
void scroll_bounds(const EventList &day, int current, int *lo, int *hi);

}  // namespace model

#endif  // MODEL_DAY_H
