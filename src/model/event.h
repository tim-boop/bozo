#ifndef MODEL_EVENT_H
#define MODEL_EVENT_H

#include <stddef.h>
#include <string.h>

namespace model {

/* One calendar event, as pure data. `start_min` is minutes since midnight
 * (e.g. 9:00 == 540); the UI layer turns that into a "9:00a" style string.
 * `all_day` events keep start_min == 0 so they sort first and render "All day".
 * `title` points at storage the event does not own - for mock data that's a
 * string literal; for a live source it's a buffer inside the owning EventList.
 * No end time yet: the current-event rule only needs start times (see day.h). */
struct CalendarEvent {
  int start_min;
  bool all_day;
  const char *title;
};

/* A day's worth of events, fixed-capacity so nothing is heap-allocated. A
 * source fills `items[0..count)` in chronological order via fetchDay(). Titles
 * that a live source builds at runtime should live in `title_pool` (below) so
 * the whole day is self-contained and copyable. */
constexpr size_t MAX_EVENTS_PER_DAY = 32;
constexpr size_t TITLE_MAX = 40;

struct EventList {
  CalendarEvent items[MAX_EVENTS_PER_DAY];
  size_t count;

  /* Optional backing storage for runtime-built titles. A source may point an
   * event's `title` at title_pool[i] after copying into it. Mock data uses
   * string literals instead and can ignore this. */
  char title_pool[MAX_EVENTS_PER_DAY][TITLE_MAX];

  void clear() { count = 0; }
};

/* Deep-copy `src` into `dst`, rebasing any `title` pointers that point into
 * `src.title_pool` onto `dst.title_pool` (external string literals are kept as-is). */
inline void event_list_copy(EventList &dst, const EventList &src) {
  dst.count = src.count;
  memcpy(dst.title_pool, src.title_pool, sizeof(dst.title_pool));
  const char *lo = &src.title_pool[0][0];
  const char *hi = lo + sizeof(src.title_pool);
  for (size_t i = 0; i < src.count; i++) {
    dst.items[i].start_min = src.items[i].start_min;
    dst.items[i].all_day = src.items[i].all_day;
    const char *t = src.items[i].title;
    dst.items[i].title = (t >= lo && t < hi) ? (&dst.title_pool[0][0] + (t - lo)) : t;
  }
}

/* 32-bit FNV-1a fingerprint of a day's count, start times, all-day flags and
 * NUL-terminated titles. Mirrored in companion/src/protocol/signature.ts for BLE
 * digest diffing and used locally to skip redundant e-paper refreshes. */
inline uint32_t event_list_signature(const EventList &a) {
  uint32_t h = 2166136261u;
  auto mix = [&h](uint8_t b) { h = (h ^ b) * 16777619u; };
  mix((uint8_t)a.count);
  for (size_t i = 0; i < a.count; i++) {
    const int sm = a.items[i].start_min;
    mix((uint8_t)sm);
    mix((uint8_t)(sm >> 8));
    mix((uint8_t)(sm >> 16));
    mix((uint8_t)(a.items[i].all_day ? 1 : 0));
    for (const char *t = a.items[i].title; t != nullptr && *t; t++) mix((uint8_t)*t);
    mix(0);  // title terminator, so "ab"+"c" != "a"+"bc"
  }
  return h;
}

}  // namespace model

#endif  // MODEL_EVENT_H
