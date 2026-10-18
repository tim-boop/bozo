#include "data/mock_source.h"

namespace data {

namespace {

struct Slot {
  int start_min;
  const char *title;
};

constexpr int HM(int h, int m) { return h * 60 + m; }

/* Busy weekday work schedule - long enough (13 events) to overflow the 9-row
 * window, so the Events scroll axis has something to do. Roughly mirrors the
 * original hand-built mock so "today" looks familiar. */
const Slot kWorkWeekday[] = {
    {HM(9, 0), "Design Sync"},   {HM(9, 30), "Weekly Review for this week"},
    {HM(10, 30), "Coffee w/ Alex"}, {HM(11, 0), "1:1 w/ Manager"},
    {HM(13, 0), "Sprint Planning"}, {HM(14, 30), "Vendor Call"},
    {HM(16, 0), "Code Review"},   {HM(17, 30), "Gym"},
    {HM(18, 30), "Dentist"},      {HM(19, 30), "Dinner w/ Sam"},
    {HM(20, 30), "Team Retro"},   {HM(21, 0), "Call Mom"},
    {HM(21, 30), "Park Run"},
};

const Slot kWorkWeekend[] = {
    {HM(10, 0), "Deploy window"},
    {HM(15, 0), "On-call check"},
};

const Slot kPersonalWeekday[] = {
    {HM(7, 30), "Morning run"}, {HM(12, 30), "Lunch w/ Jo"},
    {HM(18, 0), "Groceries"},   {HM(19, 0), "Cook dinner"},
    {HM(21, 0), "Read"},
};

const Slot kPersonalWeekend[] = {
    {HM(9, 0), "Farmers market"}, {HM(10, 30), "Brunch"},
    {HM(12, 0), "Beach"},         {HM(14, 0), "Nap"},
    {HM(16, 0), "Board games"},   {HM(18, 30), "BBQ w/ friends"},
    {HM(20, 0), "Movie night"},   {HM(22, 0), "Stargazing"},
};

void copy_slots(const Slot *slots, size_t n, model::EventList &out) {
  if (n > model::MAX_EVENTS_PER_DAY) n = model::MAX_EVENTS_PER_DAY;
  for (size_t i = 0; i < n; i++) {
    out.items[i].start_min = slots[i].start_min;
    out.items[i].title = slots[i].title;
  }
  out.count = n;
}

}  // namespace

bool MockSource::fetchDay(const model::Date &day, model::EventList &out) {
  out.clear();
  const int wd = model::date_weekday(day);          // 0 = Sun .. 6 = Sat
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
