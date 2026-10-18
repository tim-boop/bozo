#include <Arduino.h>

#include "app/app.h"
#include "platform/sleep.h"

// Reserve 16KB for loopTask so stack-allocated EventLists (~1.6KB) have headroom.
SET_LOOP_TASK_STACK_SIZE(16 * 1024);

void setup() {
  Serial.begin(115200);
  // Wait for USB-CDC enumeration on cold boot only; deep-sleep wakes skip it
  // to avoid burning 1.5s of active CPU per wake on battery.
  if (platform::sleep_wake_cause() == platform::WakeCause::ColdBoot) delay(1500);
  app::begin();
}

void loop() {
  app::tick();
  delay(5);  // button poll cadence; LVGL is driven by its own task
}
