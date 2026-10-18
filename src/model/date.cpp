#include "model/date.h"

#include <stdio.h>

namespace model {

/* Days since an arbitrary fixed epoch (0000-03-01), using the standard
 * civil-from/to-days algorithm (Howard Hinnant's). Correct for all Gregorian
 * dates and cheap - no libc time, no timezone. */
static long to_days(const Date &d) {
  int y = d.year;
  const int m = d.month;
  y -= (m <= 2) ? 1 : 0;
  const long era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d.day - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (long)doe - 719468;
}

static Date from_days(long z) {
  z += 719468;
  const long era = (z >= 0 ? z : z - 146096) / 146097;
  const unsigned doe = (unsigned)(z - era * 146097);
  const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
  const long y = (long)yoe + era * 400;
  const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  const unsigned mp = (5 * doy + 2) / 153;
  const unsigned day = doy - (153 * mp + 2) / 5 + 1;
  const unsigned month = mp + (mp < 10 ? 3 : -9);
  Date out;
  out.year = (int)(y + (month <= 2 ? 1 : 0));
  out.month = (int)month;
  out.day = (int)day;
  return out;
}

bool date_equal(const Date &a, const Date &b) {
  return a.year == b.year && a.month == b.month && a.day == b.day;
}

Date date_add_days(const Date &d, int delta) {
  return from_days(to_days(d) + delta);
}

int date_diff_days(const Date &a, const Date &b) {
  return (int)(to_days(a) - to_days(b));
}

int date_weekday(const Date &d) {
  // 1970-01-01 was a Thursday (weekday 4). to_days() is 0 at 1970-01-01.
  long z = to_days(d);
  int wd = (int)((z % 7 + 4) % 7);  // 0 = Sunday
  if (wd < 0) wd += 7;
  return wd;
}

char *date_spine_label(const Date &d, char *buf, size_t buf_len) {
  static const char *kNames[7] = {"SUNDAY",   "MONDAY", "TUESDAY", "WEDNESDAY",
                                  "THURSDAY", "FRIDAY", "SATURDAY"};
  static const char *kMonths[12] = {"JAN", "FEB", "MAR", "APR", "MAY", "JUN",
                                    "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"};
  /* Day-first, named month, no year: the full ISO date pushed the longest
   * weekday (WEDNESDAY) past the 196px spine on wide-digit dates. This form's
   * worst case (WEDNESDAY 09 AUG) clears the budget with room to spare, and a
   * day-view rarely needs the year - so it's dropped rather than shrunk. */
  snprintf(buf, buf_len, "%s %02d %s", kNames[date_weekday(d)], d.day,
           kMonths[d.month - 1]);
  return buf;
}

}  // namespace model
