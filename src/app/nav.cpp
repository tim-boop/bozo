#include "app/nav.h"

namespace app {

static int clamp_int(int v, int lo, int hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

NavState nav_init(const model::Date &today) {
  NavState s;
  s.source_index = 0;
  s.day = today;
  s.scroll = 0;
  s.axis = Axis::Day;
  s.pairing_open = true;  // pure default; app::begin() applies the real one
  return s;
}

static bool axis_usable(Axis a, const NavBounds &b) {
  return a != Axis::Events || b.scroll_lo != b.scroll_hi;
}

bool nav_settle(NavState &s, const NavBounds &b) {
  if (axis_usable(s.axis, b)) return false;
  // Day and Pairing are always usable, so this can't spin.
  do {
    s.axis = (Axis)(((int)s.axis + 1) % AXIS_COUNT);
  } while (!axis_usable(s.axis, b));
  return true;
}

static bool cycle_axis(NavState &s, const NavBounds &b) {
  s.axis = (Axis)(((int)s.axis + 1) % AXIS_COUNT);
  // Nothing above or below to scroll: don't make the user stop on EVT.
  nav_settle(s, b);
  return true;
}

/* Step the active axis by dir (+1 for Next, -1 for Prev). Changing day or
 * source resets the event scroll, since the old offset is meaningless against a
 * different day's list. */
static bool step_axis(NavState &s, int dir, const NavBounds &b) {
  switch (s.axis) {
    case Axis::Day:
      s.day = model::date_add_days(s.day, dir);
      s.scroll = 0;
      return true;

    case Axis::Events: {
      int ns = clamp_int(s.scroll + dir, b.scroll_lo, b.scroll_hi);
      if (ns == s.scroll) return false;
      s.scroll = ns;
      return true;
    }

    case Axis::Source: {
      if (b.source_count <= 1) return false;
      int ni = (s.source_index + dir) % b.source_count;
      if (ni < 0) ni += b.source_count;
      s.source_index = ni;
      s.scroll = 0;
      return true;
    }

    case Axis::Pairing:
      s.pairing_open = !s.pairing_open;
      return true;
  }
  return false;
}

bool nav_apply(NavState &s, input::Intent it, const NavBounds &b) {
  switch (it) {
    case input::Intent::CycleAxis:
      return cycle_axis(s, b);
    case input::Intent::Prev:
      return step_axis(s, -1, b);
    case input::Intent::Next:
      return step_axis(s, +1, b);
  }
  return false;
}

const char *axis_hint(Axis a) {
  switch (a) {
    case Axis::Day:
      return "DAY";
    case Axis::Events:
      return "EVT";
    case Axis::Source:
      return "SRC";
    case Axis::Pairing:
      // Never actually drawn - app::paint() routes this axis to
      // paint_pairing() before vm.axis_hint would be read - but the switch
      // stays exhaustive so a future caller can't read "" and wonder why.
      return "PAIR";
  }
  return "";
}

}  // namespace app
