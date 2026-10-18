#include "app/power_ledger.h"

#include <Arduino.h> // millis(), Serial
#include <stdio.h>   // snprintf

#include "platform/clock.h"
#include "platform/persist.h"

namespace app {

namespace {

/* Estimated per-state currents, in mA. These are the ONLY estimates in the
 * ledger
 * - every duration it multiplies them by is measured. Datasheet-class figures
 * for an ESP32-C6 at 160MHz plus this board's peripherals; refine them if you
 * ever put a meter on the battery lead, and the reported milliamps get better
 * while the duty cycle they scale stays exactly as trustworthy as it was. */
constexpr float kIActiveMa = 30.0f;     // awake, 160MHz, radio off
constexpr float kIRadioExtraMa = 55.0f; // ADDED while the radio is powered
constexpr float kILightMa = 1.5f;       // light sleep, radio off
constexpr float kIDeepMa = 0.05f;       // deep sleep with the rails parked
constexpr float kPaintMas = 30.0f;      // one full panel refresh: ~2s at ~15mA

/* Cell size the projection is quoted against. Usable rather than nameplate: the
 * app powers off at kBattCriticalMv with charge left in the cell. */
constexpr float kCellMah = 400.0f;
constexpr float kUsableFraction = 0.9f;

/* Flush to RTC memory this often. Frequent enough that a crash or a rail cut
 * loses little, rare enough to be free (an RTC-RAM struct copy). */
constexpr uint32_t kFlushIntervalMs = 30u * 1000u;

platform::PowerCounters s_c;

/* millis() / radio-ms watermarks, so each tick adds only what's new. s_last_ms
 * starts at 0 deliberately: the first tick then charges the ledger for the
 * whole boot, including the bring-up that ran before ledger_begin(). */
uint32_t s_last_ms = 0;
uint32_t s_last_radio_ms = 0;
uint32_t s_flush_ms = 0;

/* Stamp the ledger's start time, back-dated to this boot's power-on so
 * `elapsed` and `awake_ms` cover the same window when the clock arrives late. */
void stamp_epoch_start_if_unset() {
  if (s_c.epoch_start != 0)
    return;
  const uint32_t epoch = platform::clock_epoch();
  if (epoch == 0)
    return; // no wall clock yet; try again next tick
  // Round uptime up so whole-second epoch deltas never fall short of awake_ms.
  const uint32_t uptime_s = (millis() + 999u) / 1000u;
  s_c.epoch_start = (epoch > uptime_s) ? epoch - uptime_s : epoch;
}

/* Seconds the ledger has been accumulating, or 0 when the clock has never been
 * synced (so no wall-clock reference exists). Deep-sleep time is derived from
 * this, which is what keeps the accounting cheap and impossible to
 * double-count. */
uint32_t elapsed_s_at(const platform::PowerCounters &c, uint32_t now_epoch) {
  if (c.epoch_start == 0 || now_epoch == 0 || now_epoch < c.epoch_start)
    return 0;
  return now_epoch - c.epoch_start;
}

void format_duration(uint32_t seconds, char *out, size_t cap) {
  if (seconds >= 3600) {
    snprintf(out, cap, "%uh%02um", (unsigned)(seconds / 3600),
             (unsigned)((seconds % 3600) / 60));
  } else if (seconds >= 60) {
    snprintf(out, cap, "%um%02us", (unsigned)(seconds / 60),
             (unsigned)(seconds % 60));
  } else {
    snprintf(out, cap, "%us", (unsigned)seconds);
  }
}

} // namespace

/* Defined below; declared here because ledger_begin() reports a recovered
 * snapshot before the live ledger exists. */
void report_counters(const char *tag, const platform::PowerCounters &c,
                     uint32_t now_epoch);

void ledger_begin(platform::WakeCause cause) {
  if (!platform::persist_power(&s_c)) {
    // RTC memory is empty (cold boot, reflash, or reset); report any NVS backup
    // from the previous window before starting fresh.
    platform::PowerCounters backup{};
    if (platform::persist_power_restore(&backup) && backup.boots > 0) {
      report_counters("recovered", backup, backup.saved_at);
      Serial.println(
          "[ledger] ^ last snapshot written before the previous boot "
          "ended; a fresh window starts now");
    }
    s_c = platform::PowerCounters{};
  }

  s_c.boots++;
  switch (cause) {
  case platform::WakeCause::Timer:
    s_c.wakes_timer++;
    break;
  case platform::WakeCause::Button:
    s_c.wakes_button++;
    break;
  default:
    s_c.wakes_cold++;
    break;
  }
  stamp_epoch_start_if_unset();

  s_last_ms = 0; // charge this boot from t=0, not from here
  s_flush_ms = millis();
  // Persist the boot count immediately: a boot that then hangs or browns out is
  // exactly the kind of boot worth knowing about.
  platform::persist_set_power(s_c);
}

void ledger_tick() {
  const uint32_t now = millis();
  s_c.awake_ms += now - s_last_ms;
  s_last_ms = now;

  // A cold boot starts with no clock; adopt the epoch once the phone sets it.
  stamp_epoch_start_if_unset();

  if (now - s_flush_ms >= kFlushIntervalMs) {
    s_flush_ms = now;
    platform::persist_set_power(s_c);
  }
}

void ledger_note_paint() { s_c.paints++; }

void ledger_note_light_sleep(uint32_t slept_ms) { s_c.light_ms += slept_ms; }

void ledger_flush() {
  ledger_tick(); // fold in the time since the last accumulate first
  s_c.saved_at = platform::clock_epoch();
  platform::persist_set_power(s_c);
  // RTC memory dies with a reset; this does not. Once per sleep, not per tick.
  platform::persist_power_backup(s_c);
  // Same durability for the clock: a cold boot must not fall back to the demo
  // date. Written here because this runs on the way into every sleep.
  platform::persist_save_clock(s_c.saved_at);
}

/* Print one [ledger] line for `c`, measured as of `now_epoch`. Split out from
 * ledger_report() so a snapshot RECOVERED from flash can be printed against
 * its own saved_at rather than against the current time - after a freeze, the
 * difference is hours of frozen board reported as if it had been asleep. */
void report_counters(const char *tag, const platform::PowerCounters &c,
                     uint32_t now_epoch) {
  const platform::PowerCounters &s_c = c;
  const uint32_t elapsed = elapsed_s_at(c, now_epoch);
  const uint64_t elapsed_ms = (uint64_t)elapsed * 1000ull;
  // Clamp awake_ms to elapsed_ms in case a phone sync stepped the wall clock.
  const uint64_t awake_ms = (s_c.awake_ms < elapsed_ms || elapsed_ms == 0)
                                ? s_c.awake_ms
                                : elapsed_ms;
  const uint64_t deep_ms =
      (elapsed_ms > awake_ms) ? elapsed_ms - awake_ms : 0ull;
  // light_ms and radio_ms overlap awake_ms (see persist.h).
  const uint64_t light_ms = (s_c.light_ms < awake_ms) ? s_c.light_ms : awake_ms;
  const uint64_t active_ms = awake_ms - light_ms;

  char up[16], awake_str[16];
  format_duration(elapsed, up, sizeof(up));
  format_duration((uint32_t)(awake_ms / 1000ull), awake_str, sizeof(awake_str));

  const float duty =
      elapsed_ms ? (100.0f * (float)awake_ms / (float)elapsed_ms) : 0.0f;
  const float charge_mas = (float)active_ms / 1000.0f * kIActiveMa +
                           (float)s_c.radio_ms / 1000.0f * kIRadioExtraMa +
                           (float)light_ms / 1000.0f * kILightMa +
                           (float)deep_ms / 1000.0f * kIDeepMa +
                           (float)s_c.paints * kPaintMas;
  const float avg_ma = elapsed ? charge_mas / (float)elapsed : 0.0f;
  const float days = (avg_ma > 0.001f)
                         ? (kCellMah * kUsableFraction) / (avg_ma * 24.0f)
                         : 0.0f;

  // Compose into a single buffer so concurrent tasks on Serial cannot interleave
  // mid-line and break tools/power_report.py.
  char line[256];
  int n = snprintf(line, sizeof(line),
                   "[ledger] %s up=%s boots=%u (cold %u timer %u btn %u) "
                   "awake=%s (%.2f%%) radio=%us light=%us paints=%u",
                   tag, up, (unsigned)s_c.boots, (unsigned)s_c.wakes_cold,
                   (unsigned)s_c.wakes_timer, (unsigned)s_c.wakes_button,
                   awake_str, duty, (unsigned)(s_c.radio_ms / 1000u),
                   (unsigned)(light_ms / 1000ull), (unsigned)s_c.paints);
  if (n < 0)
    return;
  if (elapsed == 0) {
    n += snprintf(line + n, sizeof(line) - (size_t)n,
                  " est=? (clock not yet synced)\n");
  } else {
    n += snprintf(line + n, sizeof(line) - (size_t)n,
                  " est=%.2fmA -> ~%.1fd on %.0fmAh\n", avg_ma, days, kCellMah);
  }
  if (n > (int)sizeof(line))
    n = (int)sizeof(line);
  Serial.write((const uint8_t *)line, (size_t)n);
}

void ledger_report(const char *tag) {
  ledger_tick();
  report_counters(tag, s_c, platform::clock_epoch());
}

} // namespace app
