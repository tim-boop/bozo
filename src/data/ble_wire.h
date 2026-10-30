#ifndef DATA_BLE_WIRE_H
#define DATA_BLE_WIRE_H

#include <stddef.h>
#include <stdint.h>

#include "model/date.h"
#include "model/event.h"

namespace data {

/* The BLE message layouts, and nothing else.
 *
 * Separate from platform/ble (which owns connections and frames) and from
 * ble_source (which owns what the device does with a day) so that this file can be
 * read side by side with its mirror, companion/src/protocol/codec.ts. Every offset
 * here has a twin there; a drift between them is the one bug on this link that
 * fails silently, so keep them in one commit.
 *
 * Little-endian throughout, which is free on this chip. See
 * docs/project_notes/ble_companion.md for the field-by-field spec. */

constexpr uint8_t kWireVersion = 1;

/* All four are mirrors of the phone's constants, which are themselves mirrors of
 * model/event.h. They are NOT free parameters. */
constexpr uint8_t kMaxSlots = 2;
constexpr uint8_t kMaxDaysPerWindow = 7;
constexpr size_t kWindowBodyMax = 2048;  // MAX_WINDOW_BYTES; sizes the slot store
constexpr size_t kSlotNameBytes = 15;
constexpr size_t kTitleBytes = model::TITLE_MAX - 1;

/* The phone's own name, appended to CONFIG after the
 * slot names as a length-prefixed field with no version bump: an old app
 * simply never sends the trailing bytes, and an old firmware never reads
 * past the slot names it already expects, so both directions of a mismatched
 * build stay compatible. Mirrors companion/src/protocol/constants.ts
 * PHONE_NAME_BYTES. */
constexpr size_t kPhoneNameBytes = 23;

/* CRC-16/CCITT-FALSE. BLE already checks each PDU, so this guards REASSEMBLY: a
 * dropped or reordered frame yields a structurally valid but wrong message, and
 * the failure we care about is the panel wearing a mangled day for hours. */
uint16_t wire_crc16(const uint8_t *data, size_t len);

/* ------------------------------------------------------------------ CONFIG */

/* The clock, timezone and calendar names, from the phone. Sent first in a session
 * so a board with a cold clock shows the right day even if the window then fails. */
struct BleConfig {
  uint32_t epoch_utc;
  int16_t tz_offset_min;  // minutes to ADD to UTC for local time; may be negative
  uint8_t slot_count;
  char names[kMaxSlots][kSlotNameBytes + 1];
  /* Empty when the message carried none (an old app, or the phone hasn't
   * been asked to name itself yet) - the caller then keeps whatever is
   * already stored, the same "absent means keep the old value" rule the
   * slot names already follow below. */
  char phone_name[kPhoneNameBytes + 1];
};

bool wire_decode_config(const uint8_t *msg, size_t len, BleConfig *out);

/* ------------------------------------------------------------------ WINDOW */

/* A decoded WINDOW header plus a pointer INTO the caller's message at the start of
 * the DayRecord stream. The stream is deliberately not unpacked here: the device
 * stores it verbatim and decodes one day at a time on demand, which is what lets a
 * week of events live in 2KB instead of seven 1.6KB EventLists. */
struct BleWindowHeader {
  uint8_t slot;
  uint8_t day_count;
  model::Date from;
  const uint8_t *body;
  size_t body_len;
};

/* Validate version, slot, day count and CRC, and locate the body. False on any of
 * them - a rejected window leaves the previously stored one intact, which is the
 * right outcome: stale-but-coherent beats half-replaced. */
bool wire_decode_window(const uint8_t *msg, size_t len, BleWindowHeader *out);

/* Walk the DayRecord stream to day `index`. Returns nullptr if the stream is
 * shorter than it claims (a truncated or corrupt body that still passed CRC can
 * only come from a bug, but must not read off the end). */
const uint8_t *wire_day_record(const uint8_t *body, size_t body_len, uint8_t index);

/* The stored FNV-1a fingerprint of a record's events. Read rather than recomputed
 * so DIGEST costs a memcpy: the phone put a value here describing exactly these
 * bytes, and recomputing would only be able to disagree with it. */
uint32_t wire_day_signature(const uint8_t *record);

/* Unpack one record into `out`, copying titles into out.title_pool so the result
 * is self-contained and copyable (see model/event.h). `avail` is how many bytes
 * remain from `record` to the end of the body. */
bool wire_day_events(const uint8_t *record, size_t avail, model::EventList &out);

/* ------------------------------------------------- DIGEST / REQUEST / STATUS */

/* Largest encoded DIGEST: 8-byte header + one u32 per day. */
constexpr size_t kDigestBytesMax = 8 + 4 * kMaxDaysPerWindow;
constexpr size_t kRequestBytes = 8;
/* STATUS grew a 5-byte tail (board state + next wake) and then a firmware patch
 * digit, both with NO version bump: the fields are appended, so an older reader
 * stops after a shorter length and sees exactly what it saw before.
 * kStatusHeadBytes is the original prefix, kStatusTailBytes adds the state tail,
 * kStatusBytes the patch digit. */
constexpr size_t kStatusHeadBytes = 10;
constexpr size_t kStatusTailBytes = 15;
constexpr size_t kStatusBytes = 16;

size_t wire_encode_digest(uint8_t *buf, size_t cap, uint8_t slot,
                          const model::Date &from, const uint32_t *sigs,
                          uint8_t count);

size_t wire_encode_request(uint8_t *buf, size_t cap, uint8_t slot,
                           const model::Date &from, uint8_t day_count);

/* What the board is doing right now, for the phone's notification.
 *
 * The phone cannot infer any of this. On a 1-hour cadence with a ~10s useful
 * window the link is down ~99% of the time, so "not connected" is the normal,
 * healthy state and says nothing about whether the board is well. These three
 * values are the difference between a notification that reads "Disconnected"
 * forever and one that reads "Asleep until 10:00". */
enum class BoardState : uint8_t {
  /* Awake for a person: a button woke it, or it just powered on. Holds the full
   * interactive window open whether or not anything is syncing. */
  Interactive = 0,
  /* Awake for the phone: a timer wake, up only long enough to exchange days. */
  Syncing = 1,
  /* About to stop the CPU. Sent as the last message before hanging up, so
   * next_wake_epoch is the one fact the phone cannot observe for itself. */
  Sleeping = 2,
};

/* The board's account of itself. `charging` is inferred from voltage on this
 * board, not measured, which is why it is a separate flag from on_usb. */
struct BleStatus {
  uint8_t battery_pct;
  bool on_usb;
  bool charging;
  bool low;
  uint8_t cal_slot;  // which calendar is on the panel right now
  uint32_t last_sync_epoch;
  uint8_t fw_major;
  uint8_t fw_minor;
  uint8_t fw_patch;
  BoardState state;
  /* Unix UTC of the next scheduled wake, or 0 when not known (the board has no
   * real clock yet, or it is awake with no sleep scheduled). Only meaningful
   * alongside state == Sleeping. */
  uint32_t next_wake_epoch;
};

size_t wire_encode_status(uint8_t *buf, size_t cap, const BleStatus &s);

}  // namespace data

#endif  // DATA_BLE_WIRE_H
