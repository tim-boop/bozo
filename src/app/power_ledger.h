#ifndef APP_POWER_LEDGER_H
#define APP_POWER_LEDGER_H

#include <stdint.h>

#include "platform/sleep.h"  // platform::WakeCause

namespace app {

/* Measures the device's duty cycle across deep sleeps and reports it as a
 * `[ledger]` log line. Tracks time in each state and wake counts in RTC memory
 * (platform::PowerCounters), backed up to NVS before sleep. */

/* Load retained counters (or start fresh on cold boot), count this wake against
 * `cause`, and stamp the start epoch if the clock is synced. */
void ledger_begin(platform::WakeCause cause);

/* Accumulate elapsed time and radio-on time into the counters, and flush them to
 * RTC memory on a slow cadence. Call every tick; it's a few comparisons. */
void ledger_tick();

/* Record work that has a per-event cost the wall clock can't see. */
void ledger_note_paint();
void ledger_note_light_sleep(uint32_t slept_ms);

/* Force the counters to RTC memory. Call immediately before anything that stops
 * the CPU, or that boot's accounting is lost. */
void ledger_flush();

/* Print the `[ledger] <tag> ...` summary line. `tag` says which moment this is
 * ("boot", "presleep", ...) so a log can be read back in order.
 *
 * The percentage is the number that matters: it is the measured duty cycle, and
 * every power lever exists to push it down. The `est=` current
 * applies estimated per-state currents to the measured durations - believe its
 * trend, not its digits. */
void ledger_report(const char *tag);

}  // namespace app

#endif  // APP_POWER_LEDGER_H
