#ifndef MODEL_DATE_H
#define MODEL_DATE_H

#include <stddef.h>

namespace model {

/* A plain calendar date (proleptic Gregorian). month is 1-12, day is 1-31.
 * No time-of-day here - that's the clock's job (see platform/clock.h). */
struct Date {
  int year;
  int month;  // 1-12
  int day;    // 1-31
};

bool date_equal(const Date &a, const Date &b);

/* Date arithmetic done by converting to a day-count and back, so month lengths
 * and leap years are handled once and correctly. `delta` may be negative. */
Date date_add_days(const Date &d, int delta);

/* Signed day difference a - b (tomorrow - today == 1). Lets the cache measure
 * how far a day sits from today for furthest-from-today eviction. */
int date_diff_days(const Date &a, const Date &b);

/* Day of week: 0 = Sunday .. 6 = Saturday. */
int date_weekday(const Date &d);

/* Fills `buf` with the spine label, e.g. "TUESDAY 22 JUL" (day-first, named
 * month, no year - kept short so the longest weekday fits the spine).
 * Safe/truncating. Returns buf for convenience. */
char *date_spine_label(const Date &d, char *buf, size_t buf_len);

}  // namespace model

#endif  // MODEL_DATE_H
