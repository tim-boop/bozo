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
constexpr uint8_t kPinA = (uint8_t)BOOT_BUTTON_PIN; // tap=Prev, hold=CycleAxis
constexpr uint8_t kPinB = (uint8_t)PWR_BUTTON_PIN;  // tap=Next

OneButton g_btn_a;
OneButton g_btn_b;

/* Tiny single-consumer queue drained by buttons_next(). All access is on the
 * main loop task, so no locking is needed. Overflow silently drops the oldest-
 * unlikely at human button speed. */
constexpr int kQueueCap = 8;
Intent g_queue[kQueueCap];
int g_head = 0; // next pop
int g_tail = 0; // next push
int g_size = 0;

void enqueue(Intent it) {
  if (g_size == kQueueCap) {
    g_head = (g_head + 1) % kQueueCap; // drop oldest
    g_size--;
  }
  g_queue[g_tail] = it;
  g_tail = (g_tail + 1) % kQueueCap;
  g_size++;
}

/* Button B is the PWR button: a deliberate long hold is the shutdown gesture,
 * so its long-press threshold is stretched well past a normal tap. */
constexpr unsigned kPwrHoldMs = 2000;

void on_click_a() { enqueue(Intent::Prev); }
void on_long_a() { enqueue(Intent::CycleAxis); }
void on_click_b() { enqueue(Intent::Next); }
void on_long_b() { enqueue(Intent::PowerOff); }

} // namespace

void buttons_init() {
  g_btn_a.setup(kPinA, INPUT_PULLUP, true);
  g_btn_b.setup(kPinB, INPUT_PULLUP, true);

  g_btn_a.attachClick(on_click_a);
  g_btn_a.attachLongPressStart(on_long_a);
  g_btn_b.attachClick(on_click_b);
  // Hold PWR ~2s to power off. A quick tap still fires the click (Next) well
  // before this threshold, so the two gestures don't collide.
  g_btn_b.setPressMs(kPwrHoldMs);
  g_btn_b.attachLongPressStart(on_long_b);
}

void buttons_poll() {
  g_btn_a.tick();
  g_btn_b.tick();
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
  if (g_size == 0)
    return false;
  *out = g_queue[g_head];
  g_head = (g_head + 1) % kQueueCap;
  g_size--;
  return true;
}

} // namespace input
