#include "platform/battery.h"

#include "esp_adc/adc_cali.h"
#include "esp_adc/adc_cali_scheme.h"
#include "esp_adc/adc_oneshot.h"

namespace platform {

namespace {

/* BAT_ADC -> GP0 == ADC1 channel 0 on the C6. 12-bit, 12dB atten to cover the
 * ~1.6-2.1V the divided cell presents across a full LiPo swing. */
constexpr adc_channel_t kChannel = ADC_CHANNEL_0;
constexpr adc_atten_t kAtten = ADC_ATTEN_DB_12;

/* The pad sees half the cell (206k/206k divider), so scale reads back ×2. */
constexpr int kDividerNumerator = 2;

adc_oneshot_unit_handle_t g_adc = nullptr;
adc_cali_handle_t g_cali = nullptr;
bool g_ok = false;

}  // namespace

bool battery_init() {
  if (g_ok) return true;

  adc_oneshot_unit_init_cfg_t unit_cfg = {};
  unit_cfg.unit_id = ADC_UNIT_1;
  if (adc_oneshot_new_unit(&unit_cfg, &g_adc) != ESP_OK) return false;

  adc_oneshot_chan_cfg_t chan_cfg = {};
  chan_cfg.bitwidth = ADC_BITWIDTH_12;
  chan_cfg.atten = kAtten;
  if (adc_oneshot_config_channel(g_adc, kChannel, &chan_cfg) != ESP_OK) return false;

  // Curve-fitting calibration (the scheme the C6 supports) turns raw counts into
  // millivolts. Without it a read is meaningless, so treat its absence as "no
  // usable gauge" rather than reading garbage.
  adc_cali_curve_fitting_config_t cali_cfg = {};
  cali_cfg.unit_id = ADC_UNIT_1;
  cali_cfg.atten = kAtten;
  cali_cfg.bitwidth = ADC_BITWIDTH_12;
  if (adc_cali_create_scheme_curve_fitting(&cali_cfg, &g_cali) != ESP_OK) return false;

  g_ok = true;
  return true;
}

int battery_millivolts() {
  if (!g_ok) return -1;

  int raw = 0;
  if (adc_oneshot_read(g_adc, kChannel, &raw) != ESP_OK) return -1;

  int mv = 0;
  if (adc_cali_raw_to_voltage(g_cali, raw, &mv) != ESP_OK) return -1;

  return mv * kDividerNumerator;
}

}  // namespace platform
