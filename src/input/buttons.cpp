#include "input/buttons.h"

#include <Arduino.h>

#include "OneButton.h"
#include "platform/epaper_config.h"

namespace input {

namespace {

/* Physical assignment. Button A carries the dual role (tap + hold); it's the
 * BOOT button, a safe general-purpose input. Button B is the PWR button.
 * NOTE: PWR (GPIO2) may have board-level behaviour - verify on hardware; if it
 * misbehaves, remap here only. Both are active-low with internal pull-ups. */
constexpr uint8_t kPinA = (uint8_t)BOOT_BUTTON_PIN;  // tap=Prev, hold=CycleAxis
constexpr uint8_t kPinB = (uint8_t)PWR_BUTTON_PIN;   // tap=Next, hold=Record

OneButton g_btn_a;
OneButton g_btn_b;

bool g_inited = false;
bool g_suppress = false;
uint32_t g_chord_ms = 0;
bool g_chord_fired = false;

/* Tiny single-consumer queue drained by buttons_next(). All access is on the
 * main loop task, so no locking is needed. Overflow silently drops the oldest-
 * unlikely at human button speed. */
constexpr int kQueueCap = 8;
Intent g_queue[kQueueCap];
int g_head = 0;  // next pop
int g_tail = 0;  // next push
int g_size = 0;

void enqueue(Intent it) {
  if (g_size == kQueueCap) {
    g_head = (g_head + 1) % kQueueCap;  // drop oldest
    g_size--;
  }
  g_queue[g_tail] = it;
  g_tail = (g_tail + 1) % kQueueCap;
  g_size++;
}

/* Button B hold starts a note; the A+B chord remains the deliberate shutdown. */
constexpr unsigned kRecordHoldMs = 500;
constexpr uint32_t kChordHoldMs = 1500;

void on_click_a() { enqueue(Intent::Prev); }
void on_long_a() { enqueue(Intent::CycleAxis); }

void on_click_b() {
  if (g_suppress) return;
  enqueue(Intent::Next);
}

void on_long_b() {
  // A is held: this is the power-off chord, not a note.
  if (g_suppress || digitalRead(kPinA) == LOW) return;
  enqueue(Intent::RecordStart);
}

void on_long_stop_b() {
  if (g_suppress) return;
  enqueue(Intent::RecordStop);
}

void poll_chord() {
  const bool both = digitalRead(kPinA) == LOW && digitalRead(kPinB) == LOW;
  if (!both) {
    g_chord_ms = 0;
    g_chord_fired = false;
    return;
  }
  const uint32_t now = millis();
  if (g_chord_ms == 0) g_chord_ms = now;
  if (!g_chord_fired && now - g_chord_ms >= kChordHoldMs) {
    g_chord_fired = true;
    enqueue(Intent::PowerOff);
  }
}

}  // namespace

void buttons_init() {
  g_btn_a.setup(kPinA, INPUT_PULLUP, true);
  g_btn_b.setup(kPinB, INPUT_PULLUP, true);

  g_btn_a.attachClick(on_click_a);
  g_btn_a.attachLongPressStart(on_long_a);
  g_btn_b.attachClick(on_click_b);
  g_btn_b.setPressMs(kRecordHoldMs);
  g_btn_b.attachLongPressStart(on_long_b);
  g_btn_b.attachLongPressStop(on_long_stop_b);
  g_inited = true;
}

void buttons_poll() {
  poll_chord();

  // Drop OneButton's view of the wake press once it is released, so no click or
  // long-press leaks out of a suppressed wake hold.
  if (g_suppress && digitalRead(kPinA) == HIGH && digitalRead(kPinB) == HIGH) {
    g_suppress = false;
    g_btn_a.reset();
    g_btn_b.reset();
  }

  g_btn_a.tick();
  g_btn_b.tick();
}

void buttons_suppress_current_press() {
  g_suppress = true;
  g_btn_a.reset();
  g_btn_b.reset();
}

bool pwr_pressed() {
  if (!g_inited) pinMode(kPinB, INPUT_PULLUP);
  return digitalRead(kPinB) == LOW;
}

void buttons_reset() {
  // OneButton::reset() drops any in-progress press, so the release that follows
  // produces no click. Clearing the queue covers a gesture that already fired.
  g_btn_a.reset();
  g_btn_b.reset();
  g_head = g_tail = g_size = 0;
}

bool buttons_idle() {
  // Also require the Intent queue to be empty: a gesture that has already fired
  // but hasn't been consumed means work is pending, and tick() should get to it
  // before the board stops responding to anything.
  return g_size == 0 && g_btn_a.isIdle() && g_btn_b.isIdle();
}

bool buttons_next(Intent *out) {
  if (g_size == 0) return false;
  *out = g_queue[g_head];
  g_head = (g_head + 1) % kQueueCap;
  g_size--;
  return true;
}

}  // namespace input
