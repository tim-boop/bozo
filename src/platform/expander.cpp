#include "platform/expander.h"

#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"

// Vendored audio stack headers (lib/waveshare_audio); the -I paths that make
// them resolvable live in platformio.ini. IO_EXPANDER_PIN_NUM_k == (1<<k), so
// the raw masks this module hands around pass straight through.
#include "esp_io_expander.h"          // esp_io_expander_handle_t, set_dir/set_level
#include "esp_io_expander_tca9554.h"  // esp_io_expander_new_i2c_tca9554()
#include "platform/epaper_config.h"   // I2C pins
#include "port_i2c.h"                 // I2cMasterBus

namespace platform {

namespace {

esp_io_expander_handle_t g_exp = nullptr;
SemaphoreHandle_t g_lock = nullptr;
bool g_ok = false;

}  // namespace

bool expander_init() {
  if (g_ok) return true;
  if (g_lock == nullptr) g_lock = xSemaphoreCreateMutex();
  if (g_lock == nullptr) return false;

  // The I2C bus is a shared singleton - the codec stack grabs the same port via
  // the IDF driver registry, so requesting it here and there is fine.
  I2cMasterBus *bus = I2cMasterBus::requestInstance(ESP32_I2C_SCL_PIN, ESP32_I2C_SDA_PIN,
                                                    ESP32_I2C_DEV_NUM);
  if (bus == nullptr) return false;

  if (esp_io_expander_new_i2c_tca9554(bus->Get_I2cBusHandle(),
                                      ESP_IO_EXPANDER_I2C_TCA9554_ADDRESS_000,
                                      &g_exp) != ESP_OK) {
    return false;
  }
  g_ok = true;
  return true;
}

bool expander_set_dir_output(uint32_t pin_mask) {
  if (!g_ok) return false;
  xSemaphoreTake(g_lock, portMAX_DELAY);
  const bool r = esp_io_expander_set_dir(g_exp, pin_mask, IO_EXPANDER_OUTPUT) == ESP_OK;
  xSemaphoreGive(g_lock);
  return r;
}

bool expander_set_level(uint32_t pin_mask, int level) {
  if (!g_ok) return false;
  xSemaphoreTake(g_lock, portMAX_DELAY);
  const bool r = esp_io_expander_set_level(g_exp, pin_mask, level) == ESP_OK;
  xSemaphoreGive(g_lock);
  return r;
}

}  // namespace platform
