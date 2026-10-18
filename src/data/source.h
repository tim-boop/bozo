#ifndef DATA_SOURCE_H
#define DATA_SOURCE_H

#include "model/date.h"
#include "model/event.h"

namespace data {

/* What a caching source is currently doing about one particular day. The UI uses
 * this to pick its badge and the app uses it to decide whether it may sleep, so
 * both stop guessing from a wall-clock timeout: a fetch waits on a phone that may
 * take a while to appear, which no fixed timeout can tell apart from a failure. */
enum class FetchState : uint8_t {
  Idle,     // nothing outstanding - what's cached (or absent) is the answer
  Pending,  // queued or in flight; show SYNC, and don't sleep on it yet
};

/* The one seam between "where events come from" and the rest of the app. Mock
 * data, a phone over BLE, an SD cache - each is a CalendarSource, and nothing
 * above this layer knows which concrete one it's talking to. Keep it this
 * small: a name for the UI, and a way to fill a day's events. */
class CalendarSource {
 public:
  virtual ~CalendarSource() = default;

  /* Short human label shown on screen, e.g. "Work" / "Personal". */
  virtual const char *name() const = 0;

  /* Fill `out` with `day`'s events in chronological order. Returns false if the
   * day couldn't be produced (e.g. network down); on false `out` is cleared.
   * Implementations must not exceed model::MAX_EVENTS_PER_DAY. */
  virtual bool fetchDay(const model::Date &day, model::EventList &out) = 0;

  /* Fill a contiguous run of `count` days starting at `from`: out[k] receives
   * events for (from + k days). Lets a source that can produce a range in ONE
   * round-trip (the phone answers with a whole window) do so, instead of `count`
   * separate calls - the caching source uses this to prefetch a window around
   * the viewed day. The default loops fetchDay so sources that don't care (mock)
   * need no changes.
   * Returns true if the range was produced; on false, out[] is left untouched so
   * a caller can keep any previously cached copies. */
  virtual bool fetchRange(const model::Date &from, int count,
                          model::EventList *const out[]) {
    bool any = false;
    model::Date d = from;
    for (int k = 0; k < count; ++k) {
      if (fetchDay(d, *out[k])) any = true;
      d = model::date_add_days(d, 1);
    }
    return any;
  }

  /* Read a day WITHOUT triggering a fetch. A caching source overrides this
   * to serve whatever it holds (even stale) and never fetch, so the UI can paint
   * cached data instantly - e.g. on a calendar switch, before the refresh lands,
   * or while offline. The default just forwards to fetchDay for sources where a
   * read is already cheap/local (mock). */
  virtual bool peekDay(const model::Date &day, model::EventList &out) {
    return fetchDay(day, out);
  }

  /* Async prefetch, used only during interactive sessions. A caching source
   * overrides these to run a background fetch task: start()/stop() spawn and
   * tear it down; request() enqueues a day at the front of its work queue so a
   * miss fills fast. `force` makes the task re-fetch even if its cached slot
   * is still within TTL - needed so a deliberate action (a calendar switch)
   * can't be silently swallowed by a
   * cache that just happens to still be fresh. The app calls these
   * polymorphically; non-caching sources (mock) keep these no-ops and are
   * simply fetched synchronously.
   *
   * `prefill` asks the task to proactively warm days around today. The app passes
   * false on battery: there, the only fetches worth spending radio on are the ones
   * the user asked for by pressing a button. */
  virtual void start(bool prefill = true) { (void)prefill; }
  virtual void stop() {}
  virtual void request(const model::Date &day, bool force = false) {
    (void)day;
    (void)force;
  }

  /* Inject a known day's events directly into the cache WITHOUT a fetch, marked
   * fresh. A caching source overrides this so the app can seed it from RTC-
   * persisted days on a button wake - paging them is then an instant, radio-off
   * cache hit. Default: no-op (nothing to seed). */
  virtual void seed(const model::Date &day, const model::EventList &events) {
    (void)day;
    (void)events;
  }

  /* What this source is doing about `day` right now - see FetchState. Drives the
   * SYNC badge. Default Idle: a source with no queue is never "working on" a
   * day, it either has it or it doesn't. */
  virtual FetchState fetchState(const model::Date &day) {
    (void)day;
    return FetchState::Idle;
  }

  /* Is ANY fetch outstanding, for any day or calendar? The app uses this to hold
   * off deep sleep so a day you just paged to actually lands before the board
   * stops. Deliberately not per-day: the queue is shared. */
  virtual bool anyPending() { return false; }
};

}  // namespace data

#endif  // DATA_SOURCE_H
