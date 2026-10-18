#include "model/day.h"

namespace model {

static int clamp_int(int v, int lo, int hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

int current_index(const EventList &day, int now_min) {
  if (now_min < 0) return -1;
  int found = -1;
  for (size_t i = 0; i < day.count; i++) {
    if (day.items[i].start_min <= now_min) {
      found = (int)i;
    } else {
      break;  // events are chronological; nothing later can have started
    }
  }
  return found;
}

int next_boundary_after(const EventList &day, int now_min) {
  for (size_t i = 0; i < day.count; i++) {
    if (day.items[i].start_min > now_min) return day.items[i].start_min;
  }
  return -1;
}

/* Window start with no manual scroll: keep LEAD_PAST events above the pivot
 * (the current event, or the top if there is none), clamped so the run never
 * hangs off either end. */
static int auto_start(const EventList &day, int current) {
  if (day.count <= MAX_VISIBLE) return 0;
  const int pivot = (current >= 0) ? current : 0;
  const int max_start = (int)day.count - (int)MAX_VISIBLE;
  return clamp_int(pivot - LEAD_PAST, 0, max_start);
}

void scroll_bounds(const EventList &day, int current, int *lo, int *hi) {
  if (day.count <= MAX_VISIBLE) {
    *lo = 0;
    *hi = 0;
    return;
  }
  const int base = auto_start(day, current);
  const int max_start = (int)day.count - (int)MAX_VISIBLE;
  *lo = -base;              // scroll up to the very first event
  *hi = max_start - base;   // scroll down to the very last window
}

Window window_for(const EventList &day, int current, int scroll) {
  Window w = {0, day.count, 0, 0};
  if (day.count <= MAX_VISIBLE) return w;

  const int max_start = (int)day.count - (int)MAX_VISIBLE;
  const int start = clamp_int(auto_start(day, current) + scroll, 0, max_start);

  w.start = (size_t)start;
  w.count = MAX_VISIBLE;
  w.earlier = w.start;
  w.later = day.count - (w.start + w.count);
  return w;
}

}  // namespace model
