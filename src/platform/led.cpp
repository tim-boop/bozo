#include "platform/led.h"

#include <Arduino.h>

#include "platform/expander.h"

namespace platform {

namespace {

/* EXIO4 carries the green LED (net LED_G in the schematic). */
constexpr uint32_t kLedMask = EXPANDER_PIN(4);

/* Low-battery flash: a single short blip on a long period. ~40ms lit is plainly
 * visible; a ~5s gap keeps the average LED-on time (and its drain) near zero on a
 * cell that's already low, while still nagging often enough to be noticed. */
constexpr uint32_t kFlashOnMs = 40;
constexpr uint32_t kFlashPeriodMs = 5000;

/* The green LED is active-LOW on this board: driving EXIO4 to 0 lights it, 1
 * turns it off (confirmed on hardware - level 1 left it dark while online).
 * Flip this one constant if a board revision wires it the other way. */
constexpr int kOnLevel = 0;

bool g_ready = false;
bool g_low_batt = false;
bool g_lit = false;  // last physical state we wrote
uint32_t g_period_start_ms = 0;

void write_lit(bool lit) {
  if (lit == g_lit) return;  // no needless I2C traffic
  expander_set_level(kLedMask, lit ? kOnLevel : (kOnLevel ^ 1));
  g_lit = lit;
}

}  // namespace

void led_init() {
  if (!expander_init()) return;
  if (!expander_set_dir_output(kLedMask)) return;
  g_ready = true;
  g_period_start_ms = millis();
  write_lit(false);
}

void led_set_low_battery(bool low) { g_low_batt = low; }

void led_tick() {
  if (!g_ready) return;

  // Battery fine: hold the LED dark, nothing to signal.
  if (!g_low_batt) {
    write_lit(false);
    return;
  }

  // Low battery: one short flash at the start of each period, dark the rest of
  // it. millis() phase within the period decides on/off, so this needs no toggle
  // state beyond the period anchor.
  const uint32_t phase = millis() - g_period_start_ms;
  if (phase >= kFlashPeriodMs) {
    g_period_start_ms += kFlashPeriodMs;  // advance one period (no drift)
    write_lit(true);
    return;
  }
  write_lit(phase < kFlashOnMs);
}

}  // namespace platform
