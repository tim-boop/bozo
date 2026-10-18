#ifndef DATA_BLE_SOURCE_H
#define DATA_BLE_SOURCE_H

#include <stdint.h>

#include "data/ble_wire.h"
#include "data/source.h"

namespace data {

/* Calendars pushed from the companion phone over BLE (docs/project_notes/ble_companion.md).
 *
 * Each slot stores the received WINDOW body verbatim as a contiguous run of
 * encoded days (~2KB max per slot vs ~11KB unpacked) and unpacks a single day on
 * demand into the caller's EventList. Persisted to NVS across deep sleep and
 * power loss. */

/* Restore both slots from NVS, re-apply the timezone the last sync established,
 * then bring the radio up and advertise. Returns false if the controller would not
 * start, in which case the device still runs - from whatever it restored. */
bool ble_source_begin(const char *device_name);

/* Pump from the loop task, every tick.
 *
 * Everything that must not happen on the NimBLE host task happens here: applying a
 * clock, writing NVS, and sending notifications. The host task's job is a bounded
 * memcpy and a flag, because it has a 5KB stack and stalling it stalls the link.
 *
 * `status` is what the board says about itself when a phone connects; app/ owns
 * those facts, so it passes them down rather than this file reaching up for them. */
void ble_source_tick(const BleStatus &status);

/* Tell the phone we are about to stop, and until when.
 *
 * Call immediately before ble_source_end(), while the link is still up - it is a
 * notification like any other and needs a live connection. The phone cannot work
 * `next_wake_epoch` out for itself, and without it the app can only report that
 * the board is not connected, which on this link is true ~99% of the time and
 * says nothing. Best-effort: no phone attached is the normal case, not a fault. */
void ble_source_send_sleeping(const BleStatus &status);

/* Drop the radio. MUST be called before deep sleep or a rail cut - the ledger
 * measures time, not current, so a controller left running looks fine in it. */
void ble_source_end();

/* Can what is on the panel be trusted?
 *
 * True while a phone is connected, and for a day either side of the last accepted
 * sync. Deliberately NOT "is a phone connected right now": on this link a
 * connection is a momentary event by design, so treating disconnected as offline
 * would put a warning on the panel ~99% of the time and teach the reader to ignore
 * the one word that means something. */
bool ble_source_link_healthy();

/* Epoch of the last accepted CONFIG or WINDOW, 0 = never. Survives deep sleep in
 * NVS, so it measures the real gap rather than the gap since this boot. */
uint32_t ble_source_last_sync();

/* The stored phone name, or nullptr if none has ever
 * arrived. Also DOUBLES as the bond-derived boot default's flag: a name in
 * NVS means a phone has bonded here (see app::begin(), NavState::pairing_open)
 * - the CONFIG write that carries it requires an encrypted link, so it can
 * only have arrived post-bond. */
const char *ble_source_phone_name();

/* One numbered calendar slot whose display name arrives over CONFIG. */
class BleSource : public CalendarSource {
 public:
  explicit BleSource(uint8_t slot) : slot_(slot) {}

  const char *name() const override;

  /* Cache-only read of the stored window. This is the only way days are ever
   * produced: there is no synchronous fetch to fall back to, because the answer
   * lives on a phone that may be in another building. */
  bool peekDay(const model::Date &day, model::EventList &out) override;

  /* Same read, plus "and please send me this day" if we do not hold it. A caller
   * that wanted a blocking fetch gets the truth instead: what we have now. */
  bool fetchDay(const model::Date &day, model::EventList &out) override;

  void request(const model::Date &day, bool force = false) override;

  FetchState fetchState(const model::Date &day) override;
  bool anyPending() override;

 private:
  uint8_t slot_;
};

}  // namespace data

#endif  // DATA_BLE_SOURCE_H
