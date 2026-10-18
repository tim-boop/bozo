#ifndef DATA_MOCK_SOURCE_H
#define DATA_MOCK_SOURCE_H

#include "data/source.h"

namespace data {

/* An in-firmware fake calendar. It needs no network, so the whole UI +
 * navigation stack can be built and demonstrated against it. Two flavours
 * exist so source-switching is real; each generates a
 * plausible, day-dependent schedule so day-pagination visibly changes and busy
 * days overflow the screen (exercising event scrolling). */
enum class MockProfile {
  Work,      // busy weekdays that overflow; quiet weekends
  Personal,  // lighter weekdays; a fuller weekend
};

class MockSource : public CalendarSource {
 public:
  MockSource(const char *name, MockProfile profile)
      : name_(name), profile_(profile) {}

  const char *name() const override { return name_; }
  bool fetchDay(const model::Date &day, model::EventList &out) override;

 private:
  const char *name_;
  MockProfile profile_;
};

}  // namespace data

#endif  // DATA_MOCK_SOURCE_H
