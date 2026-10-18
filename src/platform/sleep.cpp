#include "platform/sleep.h"

#include <driver/gpio.h>
#include <esp_sleep.h>

#include <esp_timer.h>

#include "platform/epaper_config.h"  // PWR_BUTTON_PIN (GPIO2), BOOT_BUTTON_PIN (GPIO9)

namespace platform {

namespace {

/* Button B == PWR == GPIO2: an LP IO (GPIO0..7), so it can wake deep sleep. The
 * button is active-low with a pull-up, so it idles HIGH and a press pulls LOW -
 * we wake on the LOW level. */
constexpr gpio_num_t kWakeBtn = (gpio_num_t)PWR_BUTTON_PIN;

/* Button A == BOOT == GPIO9, in the HP domain. Cannot wake DEEP sleep (not an LP
 * IO) but wakes LIGHT sleep perfectly well, because the GPIO peripheral stays
 * powered there. */
constexpr gpio_num_t kWakeBtnA = (gpio_num_t)BOOT_BUTTON_PIN;

}  // namespace

WakeCause sleep_wake_cause() {
  switch (esp_sleep_get_wakeup_cause()) {
    case ESP_SLEEP_WAKEUP_TIMER:
      return WakeCause::Timer;
    // Deep-sleep GPIO wake surfaces as _GPIO on the C6; accept _EXT1 too so a
    // toolchain that routes it differently still reads as a button wake.
    case ESP_SLEEP_WAKEUP_GPIO:
    case ESP_SLEEP_WAKEUP_EXT1:
      return WakeCause::Button;
    default:
      // ESP_SLEEP_WAKEUP_UNDEFINED etc. - not woken from deep sleep, so this is a
      // genuine cold power-up (or a reflash / brown-out reset).
      return WakeCause::ColdBoot;
  }
}

void sleep_enter_deep(uint32_t seconds) {
  // Timer heartbeat.
  esp_sleep_enable_timer_wakeup((uint64_t)seconds * 1000000ULL);

  // Keep the button idling HIGH through sleep so only a real press (LOW) wakes
  // us, then arm the LOW-level GPIO wake. gpio pull config is retained into deep
  // sleep for LP IOs, which GPIO2 is.
  gpio_set_direction(kWakeBtn, GPIO_MODE_INPUT);
  gpio_pullup_en(kWakeBtn);
  gpio_pulldown_dis(kWakeBtn);
  esp_deep_sleep_enable_gpio_wakeup(1ULL << (uint32_t)kWakeBtn,
                                    ESP_GPIO_WAKEUP_GPIO_LOW);

  // Stops the CPU; the board wakes by rebooting into setup(). Never returns.
  esp_deep_sleep_start();
}

uint32_t sleep_light(uint32_t max_ms) {
  if (max_ms == 0) return 0;

  // Level-triggered GPIO wake on both buttons. The pins are already inputs with
  // pull-ups (input/buttons sets them up that way), so a press pulls them LOW.
  // Level, not edge: light-sleep GPIO wake on the C6 supports levels only.
  gpio_wakeup_enable(kWakeBtn, GPIO_INTR_LOW_LEVEL);
  gpio_wakeup_enable(kWakeBtnA, GPIO_INTR_LOW_LEVEL);
  esp_sleep_enable_gpio_wakeup();
  esp_sleep_enable_timer_wakeup((uint64_t)max_ms * 1000ULL);

  // esp_timer is corrected for time spent in light sleep, so this measures the real
  // duration - including a sleep cut short by a button, which is the interesting case.
  const int64_t before_us = esp_timer_get_time();
  esp_light_sleep_start();
  const int64_t after_us = esp_timer_get_time();

  // Disarm both sources. Leaving the GPIO wake armed would make these pins wake
  // sources for the NEXT sleep too - including the deep sleep that arms Button B
  // through a different mechanism entirely, where a still-armed Button A would be
  // an unwanted wake source in a domain that can't service it.
  gpio_wakeup_disable(kWakeBtn);
  gpio_wakeup_disable(kWakeBtnA);
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_TIMER);
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_GPIO);

  const int64_t slept_us = after_us - before_us;
  return slept_us > 0 ? (uint32_t)(slept_us / 1000) : 0u;
}

}  // namespace platform
