#include "data/ble_source.h"

#include <Arduino.h>
#include <Preferences.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <string.h>

#include "data/note_link.h"
#include "platform/ble.h"
#include "platform/clock.h"
#include "platform/persist.h"

namespace data {

namespace {

/* ONE contiguous run of days per slot, held as the encoded DayRecord stream the
 * phone sent.
 *
 * The field order is load-bearing: the header fields are exactly the first eight
 * bytes and the body follows, so persisting a slot is one putBytes of
 * (8 + body_len) with no separate header record and no staging copy. On a chip with
 * 20KB of NVS shared with the power ledger and the BLE bond keys, "write only the
 * bytes that exist" is the difference between fitting and not. */
struct SlotWindow {
  int16_t year;
  uint8_t month;
  uint8_t day;
  uint8_t day_count;
  uint8_t version;
  uint16_t body_len;
  uint8_t body[kWindowBodyMax];
};
static_assert(offsetof(SlotWindow, body) == 8, "SlotWindow header must stay 8 bytes");

constexpr size_t kSlotHeaderBytes = 8;

SlotWindow g_win[kMaxSlots];
char g_name[kMaxSlots][kSlotNameBytes + 1];
char g_phone_name[kPhoneNameBytes + 1];  // one name for the whole board's bonded phone

/* A day either side of a sync is "fresh enough to trust what is on the glass".
 * Beyond that the panel is showing something nobody has confirmed since yesterday,
 * which is worth a badge. */
constexpr uint32_t kStaleAfterSec = 26u * 3600u;
uint32_t g_last_sync = 0;

/* Set by the NimBLE host task, consumed by the loop task. `volatile` rather than a
 * lock because each is a single aligned word written by one task and read by the
 * other; the DATA they refer to is what the mutex protects. */
volatile bool g_config_pending = false;
volatile bool g_save_pending = false;
volatile bool g_send_digest = false;
BleConfig g_config;  // guarded by g_mux

/* An outstanding "send me these days" per slot. There is one user looking at one
 * day, so a new request supersedes the old one rather than joining a queue - the
 * same reasoning as CalendarPool's single user entry. */
struct Want {
  bool active;
  model::Date from;
  uint8_t count;
  uint32_t asked_ms;
  bool notified;
};
Want g_want[kMaxSlots];

SemaphoreHandle_t g_mux = nullptr;
bool g_up = false;
bool g_was_connected = false;

/* The phone can subscribe after our first notify, which is dropped. Repeat both
 * while the link is up; the session is seconds long and one landing is enough. */
constexpr uint32_t kStatusResendMs = 1500;
constexpr uint32_t kDigestResendMs = 1000;
constexpr uint32_t kDigestRepeatMs = 3000;
bool g_status_sent = false;
uint32_t g_last_status_ms = 0;
uint32_t g_last_digest_ms = 0;
uint32_t g_digest_repeat_until_ms = 0;

/* Bounded mutex wait: never block indefinitely on the render path (see hazards.md). */
bool lock(uint32_t ms = 50) {
  if (g_mux == nullptr) return false;
  return xSemaphoreTake(g_mux, pdMS_TO_TICKS(ms)) == pdTRUE;
}
void unlock() {
  if (g_mux != nullptr) xSemaphoreGive(g_mux);
}

const char *nvs_key(const char *stem, uint8_t slot) {
  static char key[8];
  snprintf(key, sizeof(key), "%s%u", stem, (unsigned)slot);
  return key;
}

void persist_load() {
  Preferences prefs;
  if (!prefs.begin("blecal", /*readOnly=*/true)) return;

  g_last_sync = prefs.getUInt("sync", 0);
  const int tz = (int)prefs.getInt("tz", INT32_MIN);
  if (tz != INT32_MIN) platform::clock_apply_offset(tz);

  for (uint8_t s = 0; s < kMaxSlots; s++) {
    const size_t n = prefs.getBytes(nvs_key("w", s), &g_win[s], sizeof(SlotWindow));
    // A short read means no stored window, or one written by an older layout. Treat
    // it as empty rather than trusting a partial struct.
    if (n < kSlotHeaderBytes || g_win[s].version != kWireVersion ||
        g_win[s].body_len > kWindowBodyMax || kSlotHeaderBytes + g_win[s].body_len != n) {
      memset(&g_win[s], 0, kSlotHeaderBytes);
      g_win[s].day_count = 0;
      g_win[s].body_len = 0;
    }
    String name = prefs.getString(nvs_key("n", s), "");
    strncpy(g_name[s], name.c_str(), kSlotNameBytes);
    g_name[s][kSlotNameBytes] = '\0';
  }
  String phone = prefs.getString("phone", "");
  strncpy(g_phone_name, phone.c_str(), kPhoneNameBytes);
  g_phone_name[kPhoneNameBytes] = '\0';
  prefs.end();
  Serial.printf("[ble] restored slot0=%ud slot1=%ud lastsync=%u phone=\"%s\"\n",
                (unsigned)g_win[0].day_count, (unsigned)g_win[1].day_count,
                (unsigned)g_last_sync, g_phone_name);
}

/* Best-effort throughout: a failed NVS write must never cost a sync or a paint.
 * Written once per accepted window - a few times a day - never per tick, because
 * NVS is wear-levelled but not free. */
void persist_save() {
  Preferences prefs;
  if (!prefs.begin("blecal", /*readOnly=*/false)) return;
  prefs.putUInt("sync", g_last_sync);
  const int tz = platform::clock_tz_offset_min();
  if (tz != INT32_MIN) prefs.putInt("tz", tz);
  for (uint8_t s = 0; s < kMaxSlots; s++) {
    prefs.putBytes(nvs_key("w", s), &g_win[s], kSlotHeaderBytes + g_win[s].body_len);
    prefs.putString(nvs_key("n", s), g_name[s]);
  }
  prefs.putString("phone", g_phone_name);
  prefs.end();
}

/* Index of `day` within a slot's stored run, or -1 if it is not held. */
int day_index(uint8_t slot, const model::Date &day) {
  const SlotWindow &w = g_win[slot];
  if (w.day_count == 0) return -1;
  const model::Date from = {(int)w.year, (int)w.month, (int)w.day};
  const int off = model::date_diff_days(day, from);
  if (off < 0 || off >= (int)w.day_count) return -1;
  return off;
}

/* --------------------------------------------------------- the inbound path */

/* Runs on the NimBLE host task. Bounded work only: validate, memcpy, set a flag.
 * Everything with a cost - the clock, NVS, notifications - is deferred to
 * ble_source_tick() on the loop task. */
void on_message(platform::BleChannel ch, const uint8_t *data, size_t len) {
  if (ch == platform::BleChannel::NoteDown) {
    note_link_on_message(data, len);
    return;
  }

  if (ch == platform::BleChannel::Config) {
    BleConfig cfg;
    if (!wire_decode_config(data, len, &cfg)) {
      Serial.println("[ble] CONFIG rejected (version or length)");
      return;
    }
    if (!lock()) return;
    g_config = cfg;
    unlock();
    g_config_pending = true;
    return;
  }

  if (ch != platform::BleChannel::Window) return;

  BleWindowHeader hdr;
  if (!wire_decode_window(data, len, &hdr)) {
    // A rejected window leaves the stored one intact, on purpose: stale-but-coherent
    // is a better thing to be wearing than half-replaced.
    Serial.println("[ble] WINDOW rejected (version, slot, crc or size)");
    return;
  }
  if (!lock(200)) {
    Serial.println("[ble] WINDOW dropped - store busy");
    return;
  }
  SlotWindow &w = g_win[hdr.slot];
  w.year = (int16_t)hdr.from.year;
  w.month = (uint8_t)hdr.from.month;
  w.day = (uint8_t)hdr.from.day;
  w.day_count = hdr.day_count;
  w.version = kWireVersion;
  w.body_len = (uint16_t)hdr.body_len;
  memcpy(w.body, hdr.body, hdr.body_len);
  // The days we were waiting for may have just arrived; the tick re-checks.
  g_want[hdr.slot].active = false;
  unlock();

  g_save_pending = true;
  g_send_digest = true;  // so the phone's next diff is against what we now hold
  Serial.printf("[ble] slot %u <- %u day(s) from %04d-%02d-%02d (%u bytes)\n",
                (unsigned)hdr.slot, (unsigned)hdr.day_count, hdr.from.year,
                hdr.from.month, hdr.from.day, (unsigned)hdr.body_len);
}

/* ------------------------------------------------------- outbound notifies */

void send_digest(uint8_t slot) {
  uint32_t sigs[kMaxDaysPerWindow];
  model::Date from;
  uint8_t count = 0;

  if (!lock()) return;
  const SlotWindow &w = g_win[slot];
  from = {(int)w.year, (int)w.month, (int)w.day};
  const uint8_t held = w.day_count > kMaxDaysPerWindow ? kMaxDaysPerWindow : w.day_count;
  for (uint8_t d = 0; d < held; d++) {
    const uint8_t *rec = wire_day_record(w.body, w.body_len, d);
    if (rec == nullptr) break;  // stream shorter than it claims; report what is real
    sigs[count++] = wire_day_signature(rec);
  }
  unlock();

  uint8_t buf[kDigestBytesMax];
  const size_t n = wire_encode_digest(buf, sizeof(buf), slot, from, sigs, count);
  if (n > 0) platform::ble_notify(platform::BleChannel::Digest, buf, n);
}

bool send_status(const BleStatus &s) {
  uint8_t buf[kStatusBytes];
  const size_t n = wire_encode_status(buf, sizeof(buf), s);
  if (n == 0) return false;
  return platform::ble_notify(platform::BleChannel::Status, buf, n);
}

void send_request(uint8_t slot) {
  uint8_t buf[kRequestBytes];
  const size_t n =
      wire_encode_request(buf, sizeof(buf), slot, g_want[slot].from, g_want[slot].count);
  if (n == 0) return;
  if (platform::ble_notify(platform::BleChannel::Request, buf, n)) {
    g_want[slot].notified = true;
    Serial.printf("[ble] asked slot %u for %u day(s) from %04d-%02d-%02d\n",
                  (unsigned)slot, (unsigned)g_want[slot].count, g_want[slot].from.year,
                  g_want[slot].from.month, g_want[slot].from.day);
  }
}

}  // namespace

/* ------------------------------------------------------------- module-level */

bool ble_source_begin(const char *device_name) {
  if (g_mux == nullptr) g_mux = xSemaphoreCreateMutex();
  for (uint8_t s = 0; s < kMaxSlots; s++) {
    g_win[s].day_count = 0;
    g_win[s].body_len = 0;
    g_name[s][0] = '\0';
    g_want[s].active = false;
  }
  g_phone_name[0] = '\0';
  // Restore BEFORE the radio comes up, so the first paint can use it whether or not
  // a phone ever appears.
  persist_load();
  note_link_begin();
  g_up = platform::ble_begin(device_name, on_message);
  return g_up;
}

void ble_source_send_sleeping(const BleStatus &status) {
  if (!g_up || !platform::ble_connected()) return;
  // The last thing the phone hears. Logged because it is otherwise unfalsifiable:
  // the link drops immediately afterwards either way.
  if (!send_status(status)) {
    Serial.println("[ble] could not tell phone we are sleeping");
    return;
  }
  Serial.printf("[ble] told phone: sleeping until %lu\n",
                (unsigned long)status.next_wake_epoch);
  /* The notify is queued to the controller, not delivered, and the next thing the
   * caller does is tear the link down. Without a beat here the farewell loses the
   * race with its own disconnect and the phone never sees it. */
  delay(120);
}

void ble_source_end() {
  if (g_save_pending) {
    g_save_pending = false;
    persist_save();
  }
  platform::ble_end();
  g_up = false;
  g_was_connected = false;
}

void ble_source_tick(const BleStatus &status) {
  if (!g_up) return;

  if (g_config_pending) {
    g_config_pending = false;
    BleConfig cfg;
    if (lock()) {
      cfg = g_config;
      unlock();
      platform::clock_set_from_phone(cfg.epoch_utc, cfg.tz_offset_min);
      // Remember the instant so a cold boot paints the right day without the phone.
      platform::persist_save_clock(platform::clock_epoch());
      for (uint8_t s = 0; s < kMaxSlots; s++) {
        if (cfg.names[s][0] != '\0') {
          strncpy(g_name[s], cfg.names[s], kSlotNameBytes);
          g_name[s][kSlotNameBytes] = '\0';
        }
      }
      if (cfg.phone_name[0] != '\0') {
        strncpy(g_phone_name, cfg.phone_name, kPhoneNameBytes);
        g_phone_name[kPhoneNameBytes] = '\0';
      }
      g_last_sync = platform::clock_epoch();
      g_save_pending = true;
      /* The phone name is in here because an absent one is otherwise invisible:
       * the pairing screen just reads NO DEVICE and there is no way to tell a
       * phone that never sent a name from one whose CONFIG never arrived. */
      Serial.printf("[ble] clock set (tz %+d min), slots \"%s\" / \"%s\", phone \"%s\"\n",
                    (int)cfg.tz_offset_min, g_name[0], g_name[1], g_phone_name);
    }
  }

  const bool connected = platform::ble_connected();
  const uint32_t now = millis();

  /* A fresh connection queues the digests: what the board holds. The phone waits
   * for them, which is what makes an unchanged fortnight cost zero bytes. */
  if (connected && !g_was_connected) {
    g_send_digest = true;
    g_digest_repeat_until_ms = now + kDigestRepeatMs;
  }
  g_was_connected = connected;

  if (!connected) {
    g_status_sent = false;
  } else if (!g_status_sent || now - g_last_status_ms >= kStatusResendMs) {
    const bool first = !g_status_sent;
    g_status_sent = send_status(status);
    if (g_status_sent) {
      g_last_status_ms = now;
      if (first)
        Serial.printf("[ble] status -> phone state=%u batt=%u%%\n",
                      (unsigned)status.state, (unsigned)status.battery_pct);
    }
  }

  if (connected && (g_send_digest || (now < g_digest_repeat_until_ms &&
                                      now - g_last_digest_ms >= kDigestResendMs))) {
    g_send_digest = false;
    g_last_digest_ms = now;
    for (uint8_t s = 0; s < kMaxSlots; s++) send_digest(s);
  }

  if (connected) {
    for (uint8_t s = 0; s < kMaxSlots; s++) {
      if (g_want[s].active && !g_want[s].notified) send_request(s);
    }
  }

  note_link_tick();

  if (g_save_pending) {
    g_save_pending = false;
    if (g_last_sync == 0) g_last_sync = platform::clock_epoch();
    persist_save();
  }
}

bool ble_source_link_healthy() {
  if (platform::ble_connected()) return true;
  if (g_last_sync == 0) return false;
  const uint32_t now = platform::clock_epoch();
  if (now == 0 || now < g_last_sync) return true;  // unknown clock: don't cry wolf
  return (now - g_last_sync) < kStaleAfterSec;
}

uint32_t ble_source_last_sync() { return g_last_sync; }

const char *ble_source_phone_name() {
  return g_phone_name[0] != '\0' ? g_phone_name : nullptr;
}

/* ------------------------------------------------------------------ BleSource */

const char *BleSource::name() const {
  if (g_name[slot_][0] != '\0') return g_name[slot_];
  // Until a phone has named it. Deliberately not "Cal 1": the label's job here is
  // to tell the reader WHERE these events come from, and the answer is the phone.
  return slot_ == 0 ? "PHONE 1" : "PHONE 2";
}

bool BleSource::peekDay(const model::Date &day, model::EventList &out) {
  out.clear();
  if (!lock()) return false;

  const int idx = day_index(slot_, day);
  if (idx < 0) {
    unlock();
    return false;
  }
  const SlotWindow &w = g_win[slot_];
  const uint8_t *rec = wire_day_record(w.body, w.body_len, (uint8_t)idx);
  if (rec == nullptr) {
    unlock();
    return false;
  }
  const size_t avail = w.body_len - (size_t)(rec - w.body);
  const bool ok = wire_day_events(rec, avail, out);
  unlock();
  return ok;
}

bool BleSource::fetchDay(const model::Date &day, model::EventList &out) {
  if (peekDay(day, out)) return true;
  request(day, /*force=*/false);
  return false;
}

void BleSource::request(const model::Date &day, bool force) {
  if (!force && day_index(slot_, day) >= 0) return;  // already held

  /* Ask for a run starting the day BEFORE the one wanted, biased forward: paging
   * is overwhelmingly forward, and one round trip that covers the next five days
   * beats five that each cover one. It replaces the stored run, which is the honest
   * consequence of a 2KB budget - the next sync re-centres it on today. */
  Want &w = g_want[slot_];
  w.from = model::date_add_days(day, -1);
  w.count = kMaxDaysPerWindow;
  w.active = true;
  w.notified = false;
  w.asked_ms = millis();
}

FetchState BleSource::fetchState(const model::Date &day) {
  if (day_index(slot_, day) >= 0) return FetchState::Idle;
  // Asked-but-not-arrived is SYNC whether or not a phone is connected right now:
  // the request is real and stands until the next sync answers it. There are no
  // retries to exhaust here, and ERR on this build would mean "connect your
  // phone", which OFFLINE already says better.
  return g_want[slot_].active ? FetchState::Pending : FetchState::Idle;
}

bool BleSource::anyPending() {
  /* Only while a phone is actually on the link, and only briefly.
   *
   * This gates deep sleep. An outstanding request with no phone in range would
   * otherwise hold the board awake for as long as the user leaves it on a day the
   * board does not hold - burning the cell to wait for something that cannot
   * arrive. */
  const Want &w = g_want[slot_];
  if (!w.active || !platform::ble_connected()) return false;
  return (millis() - w.asked_ms) < 10000u;
}

}  // namespace data
