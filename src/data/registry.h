#ifndef DATA_REGISTRY_H
#define DATA_REGISTRY_H

#include <stddef.h>

#include "data/source.h"

namespace data {

/* The configured list of calendars the device switches between, in the order
 * the Source nav axis steps through them. Backed by static instances - no heap.
 * This is the ONE place that decides which concrete sources exist; adding or
 * swapping one is an edit here and nowhere else. */
void registry_init();
size_t source_count();
CalendarSource *source_at(size_t index);

}  // namespace data

#endif  // DATA_REGISTRY_H
