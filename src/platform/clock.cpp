#include "platform/clock.h"

#include <limits.h>
#include <stdio.h>
#include <stdlib.h> // setenv
#include <string.h> // strstr
#include <sys/time.h>
#include <time.h>

namespace platform {

/* Real wall clock, read from the system time that clock_set_from_phone() sets.
 * A never-synced clock falls back to the build timestamp (build_time_now); a
 * board that has synced restores its last instant from flash first. The
 * on-board RTC (PCF85063) is a later upgrade for surviving a true power-off. */
/* 2021-01-01: any reading above this means the phone (or the retained internal
 * RTC) has really given us the time, rather than the post-reset 1970 default. */
constexpr time_t kSyncedAfter = 1609459200;

namespace {

/* Fallback for a never-synced clock: the day this firmware was built, so a
 * freshly flashed board lands near "now". Refreshes only when this file rebuilds. */
Now build_time_now() {
  static const char kMonths[] = "JanFebMarAprMayJunJulAugSepOctNovDec";
  char mon[4] = {};
  int day = 1;
  int year = 2026;
  sscanf(__DATE__, "%3s %d %d", mon, &day, &year);
  int month = 1;
  if (const char *p = strstr(kMonths, mon))
    month = (int)(p - kMonths) / 3 + 1;
  int hh = 0;
  int mm = 0;
  sscanf(__TIME__, "%d:%d", &hh, &mm);

  Now n;
  n.date = {year, month, day};
  n.minutes = hh * 60 + mm;
  return n;
}

} // namespace

uint32_t clock_epoch() {
  const time_t t = time(nullptr);
  return (t > kSyncedAfter) ? (uint32_t)t : 0u;
}

Now clock_now() {
  const time_t t = time(nullptr);
  if (t > kSyncedAfter) {
    struct tm lt;
    localtime_r(&t, &lt);
    Now n;
    n.date = {lt.tm_year + 1900, lt.tm_mon + 1, lt.tm_mday};
    n.minutes = lt.tm_hour * 60 + lt.tm_min;
    return n;
  }
  return build_time_now();
}

/* --------------------------------------------------------- phone-set clock */

namespace {
int g_tz_offset_min = INT_MIN;
} // namespace

int clock_tz_offset_min() { return g_tz_offset_min; }

void clock_apply_offset(int tz_offset_min) {
  // POSIX TZ sign is inverted relative to ISO-8601 (offset added to local to reach UTC).
  const int mins = tz_offset_min;
  const int abs_mins = mins < 0 ? -mins : mins;
  char tz[24];
  snprintf(tz, sizeof(tz), "UTC%c%02d:%02d", mins > 0 ? '-' : '+',
           abs_mins / 60, abs_mins % 60);
  setenv("TZ", tz, 1);
  tzset();
  g_tz_offset_min = mins;
}

void clock_adopt_epoch(uint32_t epoch_utc) {
  // Ignore a zero or 1970-ish epoch: stepping the clock backwards would make
  // every elapsed-time comparison in the firmware read as negative.
  if (epoch_utc <= (uint32_t)kSyncedAfter)
    return;
  struct timeval tv;
  tv.tv_sec = (time_t)epoch_utc;
  tv.tv_usec = 0;
  settimeofday(&tv, nullptr);
}

void clock_set_from_phone(uint32_t epoch_utc, int tz_offset_min) {
  clock_apply_offset(tz_offset_min);
  clock_adopt_epoch(epoch_utc);
}

} // namespace platform
