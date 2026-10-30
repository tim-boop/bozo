#include "platform/hal.h"

#include <stdio.h>    // snprintf

#include <Arduino.h>  // millis(), delay()
#include <driver/gpio.h>

#include "lvgl.h"
#include "platform/epaper_config.h"
#include "platform/panel_boot.h"
#include "platform/port_display.h"
#include "platform/port_lvgl.h"

// Defined in vendored port_display.cpp (not declared in port_display.h).
void EPD_SendCommand(uint8_t command);
void EPD_SendData(uint8_t data);

namespace platform {

/* Completed panel writes. Incremented on the LVGL task, read on the loop task;
 * volatile is enough for a monotonic 32-bit counter on this single-core-visible
 * path (readers only ever compare it against an earlier snapshot). */
static volatile uint32_t s_flushes = 0;

/* LVGL render buffer is RGB565; this panel is 1-bit, so each pixel is
 * thresholded to pure black or white as it's pushed out. Full-panel refresh
 * every flush - fine for the device's user-driven, one-render-per-action
 * cadence (partial refresh is a future optimisation). */
static void lvgl_flush_cb(lv_display_t *disp, const lv_area_t *area,
                          uint8_t *color_p) {
  uint16_t *buffer = (uint16_t *)color_p;
  EPD_Clear();
  for (int y = area->y1; y <= area->y2; y++) {
    for (int x = area->x1; x <= area->x2; x++) {
      uint8_t color = (*buffer < 0x7fff) ? DRIVER_COLOR_BLACK : DRIVER_COLOR_WHITE;
      EPD_DrawColorPixel(x, y, color);
      buffer++;
    }
  }
  EPD_DisplayPart();
  // EPD_DisplayPart() returns only once the panel reports idle, so by here the
  // image is physically settled and safe to sleep through. See hal.h.
  s_flushes = s_flushes + 1;
  // Bench timing only; a host is watching, so this write cannot stall the flush.
  if ((bool)Serial) {
    // One write, so this cannot split a [ledger] line printed by the loop task.
    char line[64];
    const int n = snprintf(
        line, sizeof(line), "[panel] flush %lu done at %lums\n",
        (unsigned long)s_flushes, (unsigned long)millis());
    if (n > 0)
      Serial.write((const uint8_t *)line,
                   (size_t)(n < (int)sizeof(line) ? n : (int)sizeof(line)));
  }
  lv_disp_flush_ready(disp);
}

/* SSD1681 DEEP_SLEEP_MODE. Mode 1 (0x01) retains the panel's RAM; mode 2 doesn't.
 * Either way the image stays on the glass, because e-paper is bistable - the
 * distinction only matters to a driver that wants to do a partial update against
 * the previous frame without rewriting it, and every boot here rewrites the whole
 * frame anyway. */
constexpr uint8_t kCmdDeepSleep = 0x10;
constexpr uint8_t kDeepSleepMode1 = 0x01;

void hal_init_cold() {
  panel_boot_cold();
  Lvgl_PortInit(lvgl_flush_cb);
}

void hal_init_warm() {
  panel_boot_warm();
  Lvgl_PortInit(lvgl_flush_cb);
}

bool hal_panel_wait_ready(uint32_t timeout_ms) {
  // Pulse hardware reset before polling BUSY: SSD1681 deep sleep holds BUSY
  // high until a reset pulse (50/20/50ms active-low, matching EPD_Init()).
  gpio_config_t rst_cfg = {};
  rst_cfg.intr_type = GPIO_INTR_DISABLE;
  rst_cfg.mode = GPIO_MODE_OUTPUT;
  rst_cfg.pin_bit_mask = 1ULL << (uint32_t)EPD_RST_PIN;
  rst_cfg.pull_up_en = GPIO_PULLUP_ENABLE;
  rst_cfg.pull_down_en = GPIO_PULLDOWN_DISABLE;
  if (gpio_config(&rst_cfg) != ESP_OK) return false;

  // Match the vendored PortDisplay_Init()'s BUSY configuration exactly - input with
  // the pull-up enabled - so what we sample here is what read_busy() would sample.
  gpio_config_t busy_cfg = {};
  busy_cfg.intr_type = GPIO_INTR_DISABLE;
  busy_cfg.mode = GPIO_MODE_INPUT;
  busy_cfg.pin_bit_mask = 1ULL << (uint32_t)EPD_BUSY_PIN;
  busy_cfg.pull_up_en = GPIO_PULLUP_ENABLE;
  busy_cfg.pull_down_en = GPIO_PULLDOWN_DISABLE;
  if (gpio_config(&busy_cfg) != ESP_OK) return false;

  gpio_set_level(EPD_RST_PIN, 1);
  delay(50);
  gpio_set_level(EPD_RST_PIN, 0);
  delay(20);
  gpio_set_level(EPD_RST_PIN, 1);
  delay(50);

  const uint32_t deadline = millis() + timeout_ms;
  while (gpio_get_level(EPD_BUSY_PIN) == 1) {  // HIGH = busy, or unpowered
    if ((int32_t)(millis() - deadline) >= 0) return false;
    delay(5);
  }
  return true;
}

void hal_panel_sleep() {
  EPD_SendCommand(kCmdDeepSleep);
  EPD_SendData(kDeepSleepMode1);

  // Park every line into the panel. Inputs with both pulls disabled: nothing driven,
  // nothing sourcing current into a rail that may be about to disappear. The SPI
  // pins belong to the peripheral until this point, and setting a direction detaches
  // the output enable, which is all we need.
  static const gpio_num_t kPanelPins[] = {EPD_CS_PIN,  EPD_DC_PIN,   EPD_SCK_PIN,
                                          EPD_MOSI_PIN, EPD_RST_PIN, EPD_BUSY_PIN};
  for (gpio_num_t pin : kPanelPins) {
    gpio_set_direction(pin, GPIO_MODE_INPUT);
    gpio_pullup_dis(pin);
    gpio_pulldown_dis(pin);
  }
}

uint32_t hal_flush_count() { return s_flushes; }

bool hal_wait_for_flush(uint32_t since, uint32_t timeout_ms) {
  const uint32_t deadline = millis() + timeout_ms;
  while (s_flushes == since) {
    if ((int32_t)(millis() - deadline) >= 0) return false;
    delay(10);  // yields to the LVGL task, which is doing the actual write
  }
  return true;
}

}  // namespace platform
