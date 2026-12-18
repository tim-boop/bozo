#include "data/mock_source.h"

namespace data {

namespace {

struct Slot {
  int start_min;
  const char *title;
  bool all_day;
};

constexpr int HM(int h, int m) { return h * 60 + m; }

/* Busy weekday work schedule - long enough (14 events) to overflow the 9-row
 * window, so the Events scroll axis has something to do. Roughly mirrors the
 * original hand-built mock so "today" looks familiar. */
const Slot kWorkWeekday[] = {
    {0, "Company offsite", true},
    {HM(9, 0), "Design Sync", false},
    {HM(9, 30), "Weekly Review for this week", false},
    {HM(10, 30), "Coffee w/ Alex", false},
    {HM(11, 0), "1:1 w/ Manager", false},
    {HM(13, 0), "Sprint Planning", false},
    {HM(14, 30), "Vendor Call", false},
    {HM(16, 0), "Code Review", false},
    {HM(17, 30), "Gym", false},
    {HM(18, 30), "Dentist", false},
    {HM(19, 30), "Dinner w/ Sam", false},
    {HM(20, 30), "Team Retro", false},
    {HM(21, 0), "Call Mom", false},
    {HM(21, 30), "Park Run", false},
};

const Slot kWorkWeekend[] = {
    {HM(10, 0), "Deploy window", false},
    {HM(15, 0), "On-call check", false},
};

const Slot kPersonalWeekday[] = {
    {HM(7, 30), "Morning run", false}, {HM(12, 30), "Lunch w/ Jo", false},
    {HM(18, 0), "Groceries", false},   {HM(19, 0), "Cook dinner", false},
    {HM(21, 0), "Read", false},
};

const Slot kPersonalWeekend[] = {
    {HM(9, 0), "Farmers market", false}, {HM(10, 30), "Brunch", false},
    {HM(12, 0), "Beach", false},         {HM(14, 0), "Nap", false},
    {HM(16, 0), "Board games", false},   {HM(18, 30), "BBQ w/ friends", false},
    {HM(20, 0), "Movie night", false},   {HM(22, 0), "Stargazing", false},
};

void copy_slots(const Slot *slots, size_t n, model::EventList &out) {
  if (n > model::MAX_EVENTS_PER_DAY) n = model::MAX_EVENTS_PER_DAY;
  for (size_t i = 0; i < n; i++) {
    out.items[i].start_min = slots[i].start_min;
    out.items[i].all_day = slots[i].all_day;
    out.items[i].title = slots[i].title;
  }
  out.count = n;
}

}  // namespace

bool MockSource::fetchDay(const model::Date &day, model::EventList &out) {
  out.clear();
  const int wd = model::date_weekday(day);  // 0 = Sun .. 6 = Sat
  const bool weekend = (wd == 0 || wd == 6);

  if (profile_ == MockProfile::Work) {
    if (weekend) {
      copy_slots(kWorkWeekend, sizeof(kWorkWeekend) / sizeof(Slot), out);
    } else {
      copy_slots(kWorkWeekday, sizeof(kWorkWeekday) / sizeof(Slot), out);
    }
  } else {
    if (weekend) {
      copy_slots(kPersonalWeekend, sizeof(kPersonalWeekend) / sizeof(Slot), out);
    } else {
      copy_slots(kPersonalWeekday, sizeof(kPersonalWeekday) / sizeof(Slot), out);
    }
  }

  /* Nudge the visible schedule day-to-day so paginating is obviously doing
   * something: drop the first event on odd days of the month. */
  if ((day.day % 2 == 1) && out.count > 1) {
    for (size_t i = 1; i < out.count; i++) out.items[i - 1] = out.items[i];
    out.count--;
  }
  return true;
}

}  // namespace data
