#include "data/ble_wire.h"

#include <string.h>

namespace data {

namespace {

/* Little-endian readers. Written out rather than memcpy'd into a typed temporary
 * so the offsets in each decoder read like the spec table they mirror. */
uint16_t rd16(const uint8_t *p) { return (uint16_t)(p[0] | ((uint16_t)p[1] << 8)); }
int16_t rds16(const uint8_t *p) { return (int16_t)rd16(p); }
uint32_t rd32(const uint8_t *p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) |
         ((uint32_t)p[3] << 24);
}
void wr16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}
void wr32(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
  p[2] = (uint8_t)(v >> 16);
  p[3] = (uint8_t)(v >> 24);
}

/* WINDOW: version, slot, day_count, reserved, crc16, year, month, day. Ten bytes,
 * sized so the u16 crc lands aligned and the DayRecord stream starts at a fixed
 * offset. */
constexpr size_t kWindowHeader = 10;
constexpr size_t kWindowCrcFrom = 6;  // crc covers bytes 6..end

// DayRecord: u8 event_count, u32 signature, then EventRecords.
constexpr size_t kDayHeader = 5;
// EventRecord: u16 start_min, u8 title_len, u8 flags (bit0 all_day), title bytes.
constexpr size_t kEventHeader = 4;

}  // namespace

uint16_t wire_crc16(const uint8_t *data, size_t len) {
  uint16_t crc = 0xffff;
  for (size_t i = 0; i < len; i++) {
    crc ^= (uint16_t)data[i] << 8;
    for (int b = 0; b < 8; b++) {
      crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021) : (uint16_t)(crc << 1);
    }
  }
  return crc;
}

/* ------------------------------------------------------------------ CONFIG */

bool wire_decode_config(const uint8_t *msg, size_t len, BleConfig *out) {
  if (len < 8 || msg[0] != kWireVersion) return false;

  out->epoch_utc = rd32(msg + 1);
  out->tz_offset_min = rds16(msg + 5);
  const uint8_t count = msg[7];
  out->slot_count = count > kMaxSlots ? kMaxSlots : count;

  size_t o = 8;
  for (uint8_t i = 0; i < count; i++) {
    if (o >= len) return false;
    const uint8_t n = msg[o++];
    if (o + n > len) return false;
    if (i < kMaxSlots) {
      // Truncate rather than refuse: an over-long name is a cosmetic problem, and
      // rejecting the message would also throw away the clock it carries.
      const size_t keep = n > kSlotNameBytes ? kSlotNameBytes : n;
      memcpy(out->names[i], msg + o, keep);
      out->names[i][keep] = '\0';
    }
    o += n;
  }
  // A slot the phone did not name still needs a label the spine can render.
  for (uint8_t i = count; i < kMaxSlots; i++) out->names[i][0] = '\0';

  // Trailing, length-prefixed, and optional - see kPhoneNameBytes. Absent
  // (an old app, or o == len exactly) leaves phone_name empty, which the
  // caller reads as "nothing new; keep the stored one".
  out->phone_name[0] = '\0';
  if (o < len) {
    const uint8_t n = msg[o++];
    if (o + n <= len) {
      const size_t keep = n > kPhoneNameBytes ? kPhoneNameBytes : n;
      memcpy(out->phone_name, msg + o, keep);
      out->phone_name[keep] = '\0';
    }
  }
  return true;
}

/* ------------------------------------------------------------------ WINDOW */

bool wire_decode_window(const uint8_t *msg, size_t len, BleWindowHeader *out) {
  if (len < kWindowHeader || msg[0] != kWireVersion) return false;

  const uint8_t slot = msg[1];
  const uint8_t day_count = msg[2];
  if (slot >= kMaxSlots || day_count > kMaxDaysPerWindow) return false;

  const uint16_t want = rd16(msg + 4);
  if (wire_crc16(msg + kWindowCrcFrom, len - kWindowCrcFrom) != want) return false;

  out->slot = slot;
  out->day_count = day_count;
  out->from.year = rds16(msg + 6);
  out->from.month = msg[8];
  out->from.day = msg[9];
  out->body = msg + kWindowHeader;
  out->body_len = len - kWindowHeader;

  // Cheap sanity on the date, so a valid-CRC-but-wrong-struct message cannot put
  // the device on a day arithmetic cannot represent.
  if (out->from.month < 1 || out->from.month > 12) return false;
  if (out->from.day < 1 || out->from.day > 31) return false;
  return out->body_len <= kWindowBodyMax;
}

const uint8_t *wire_day_record(const uint8_t *body, size_t body_len, uint8_t index) {
  size_t o = 0;
  for (uint8_t d = 0;; d++) {
    if (o + kDayHeader > body_len) return nullptr;
    if (d == index) return body + o;

    const uint8_t count = body[o];
    o += kDayHeader;
    for (uint8_t e = 0; e < count; e++) {
      if (o + kEventHeader > body_len) return nullptr;
      o += kEventHeader + body[o + 2];
    }
  }
}

uint32_t wire_day_signature(const uint8_t *record) { return rd32(record + 1); }

bool wire_day_events(const uint8_t *record, size_t avail, model::EventList &out) {
  out.clear();
  if (avail < kDayHeader) return false;

  uint8_t count = record[0];
  if (count > model::MAX_EVENTS_PER_DAY) return false;

  size_t o = kDayHeader;
  for (uint8_t e = 0; e < count; e++) {
    if (o + kEventHeader > avail) return false;
    const uint16_t start = rd16(record + o);
    const uint8_t len = record[o + 2];
    const uint8_t flags = record[o + 3];
    if (flags & ~1u) return false;
    o += kEventHeader;
    if (o + len > avail) return false;

    // The phone truncates titles on a codepoint boundary before hashing them, so
    // anything longer than the pool arrives only from a mismatched build. Clamp
    // rather than reject: one clipped title beats a blank day.
    const size_t keep = len > kTitleBytes ? kTitleBytes : len;
    char *slot = out.title_pool[e];
    memcpy(slot, record + o, keep);
    slot[keep] = '\0';
    o += len;

    out.items[e].start_min = (int)start;
    out.items[e].all_day = (flags & 1u) != 0;
    out.items[e].title = slot;
  }
  out.count = count;
  return true;
}

/* ------------------------------------------------- DIGEST / REQUEST / STATUS */

size_t wire_encode_digest(uint8_t *buf, size_t cap, uint8_t slot, const model::Date &from,
                          const uint32_t *sigs, uint8_t count) {
  const size_t need = 8 + (size_t)count * 4;
  if (cap < need || count > kMaxDaysPerWindow) return 0;

  buf[0] = kWireVersion;
  buf[1] = slot;
  buf[2] = count;
  buf[3] = 0;  // reserved
  wr16(buf + 4, (uint16_t)(int16_t)from.year);
  buf[6] = (uint8_t)from.month;
  buf[7] = (uint8_t)from.day;
  for (uint8_t i = 0; i < count; i++) wr32(buf + 8 + (size_t)i * 4, sigs[i]);
  return need;
}

size_t wire_encode_request(uint8_t *buf, size_t cap, uint8_t slot,
                           const model::Date &from, uint8_t day_count) {
  if (cap < kRequestBytes) return 0;
  buf[0] = kWireVersion;
  buf[1] = slot;
  wr16(buf + 2, (uint16_t)(int16_t)from.year);
  buf[4] = (uint8_t)from.month;
  buf[5] = (uint8_t)from.day;
  buf[6] = day_count;
  buf[7] = 0;  // reserved
  return kRequestBytes;
}

size_t wire_encode_status(uint8_t *buf, size_t cap, const BleStatus &s) {
  if (cap < kStatusBytes) return 0;
  buf[0] = kWireVersion;
  buf[1] = s.battery_pct;
  buf[2] =
      (uint8_t)((s.on_usb ? 0x01 : 0) | (s.charging ? 0x02 : 0) | (s.low ? 0x04 : 0));
  buf[3] = s.cal_slot;
  wr32(buf + 4, s.last_sync_epoch);
  buf[8] = s.fw_major;
  buf[9] = s.fw_minor;
  // Appended tail, no version bump - see kStatusHeadBytes.
  buf[10] = (uint8_t)s.state;
  wr32(buf + 11, s.next_wake_epoch);
  buf[15] = s.fw_patch;
  return kStatusBytes;
}

}  // namespace data
