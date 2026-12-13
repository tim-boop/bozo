#ifndef APP_NAV_H
#define APP_NAV_H

#include "input/intent.h"
#include "model/date.h"

namespace app {

/* The axes the buttons can drive, in cycle order (CycleAxis advances through
 * them, wrapping). Day is first so it's the active axis on boot - the most
 * common action. Adding a new axis/page is an entry here + a case in
 * nav_apply() + a render path keyed off it.
 *
 * On the Pairing axis Prev and Next both toggle NavState::pairing_open (see
 * step_axis), and it renders app::paint_pairing() instead of the calendar. */
enum class Axis {
  Day,      // prev/next day
  Events,   // scroll the day's event window up/down
  Source,   // prev/next calendar
  Pairing,  // extends BLE advertising while selected; see ble_link_state()
};

constexpr int AXIS_COUNT = 4;

/* The complete navigation state - what determines the current view. Pure data;
 * nav_apply() is the only thing that changes it. */
struct NavState {
  int source_index;
  model::Date day;
  int scroll;  // Events-axis offset from the auto-centred window
  Axis axis;
  // Whether a NEW bond may complete right now - advertising runs regardless
  bool pairing_open;
};

/* Live bounds the app supplies each time it applies an intent, so clamping/
 * wrapping stays correct as the data changes (event count, source count). */
struct NavBounds {
  int source_count;
  int scroll_lo;
  int scroll_hi;
};

/* Initial state: today, first source, Day axis, no scroll. */
NavState nav_init(const model::Date &today);

/* Apply one intent in-place. Returns true if the state actually changed (i.e.
 * the screen should be re-rendered). Pure logic - no hardware, no LVGL. */
bool nav_apply(NavState &s, input::Intent it, const NavBounds &b);

/* Skip axes the current bounds leave with nothing to do (currently an Events
 * axis with no scroll range). Call after the window changes; true if it moved. */
bool nav_settle(NavState &s, const NavBounds &b);

/* Short token for the active axis, shown in the header ("DAY"/"EVT"/"SRC"). */
const char *axis_hint(Axis a);

}  // namespace app

#endif  // APP_NAV_H
