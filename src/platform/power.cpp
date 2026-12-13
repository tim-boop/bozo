#include "platform/power.h"

#include <Arduino.h>  // delay(), Serial
#include <driver/gpio.h>
#include <esp_rom_sys.h>  // esp_rom_delay_us()

#include "platform/epaper_config.h"  // I2C pins
#include "platform/expander.h"

#ifdef CAL_RAIL_PROBE
#include <driver/i2c_master.h>

#include "port_i2c.h"  // I2cMasterBus (vendored; see platformio.ini -I)
#endif

namespace platform {

namespace {

/* EXIO5 carries BAT_Control (schematic "VBAT_PWR") - the battery rail latch. */
constexpr uint32_t kBatCtrlMask = EXPANDER_PIN(5);

/* The peripheral rails, exactly the mask the vendor's example raises in setup():
 * EXIO0 = EPD_PWR, EXIO1 = Audio_PWR (the one that enables the speaker amp),
 * EXIO3 = a spare power gate whose load isn't documented. EXIO3 is raised at boot
 * to keep vendor behaviour and dropped before sleep - if it gates nothing, dropping
 * it is free; if it gates something, holding it up through sleep was never
 * intended. */
constexpr uint32_t kPanelRail = EXPANDER_PIN(0);
constexpr uint32_t kAudioRail = EXPANDER_PIN(1);
constexpr uint32_t kSpareRail = EXPANDER_PIN(3);
constexpr uint32_t kPeripheralRails = kPanelRail | kAudioRail | kSpareRail;

/* Rails cut before deep sleep. EXIO0 (panel) stays high; see power.h. */
constexpr uint32_t kParkedRails = kAudioRail | kSpareRail;

constexpr uint32_t kRailSettleMs = 150;

bool s_panel_fault = false;

/* Fault injection (-D CAL_FAULT_PANEL): holds EXIO0 low to exercise the panel
 * bring-up guard. Never define in a shipping build. */
#ifdef CAL_FAULT_PANEL
constexpr bool kFaultPanelRail = true;
#else
constexpr bool kFaultPanelRail = false;
#endif

void rails_up() {
  expander_set_level(kPeripheralRails, 1);
  if (kFaultPanelRail) expander_set_level(kPanelRail, 0);
}

/* Clock SCL up to 9 pulses if SDA is stuck low, then issue a STOP before
 * opening the I2C master driver. */
void i2c_bus_recover() {
  constexpr gpio_num_t kSda = (gpio_num_t)ESP32_I2C_SDA_PIN;
  constexpr gpio_num_t kScl = (gpio_num_t)ESP32_I2C_SCL_PIN;

  gpio_set_direction(kSda, GPIO_MODE_INPUT);
  gpio_set_pull_mode(kSda, GPIO_PULLUP_ONLY);
  gpio_set_direction(kScl, GPIO_MODE_OUTPUT_OD);
  gpio_set_pull_mode(kScl, GPIO_PULLUP_ONLY);
  gpio_set_level(kScl, 1);

  // Nine clocks is the standard figure: enough for any slave to finish the byte
  // plus ACK it was stuck inside of.
  for (int i = 0; i < 9 && gpio_get_level(kSda) == 0; ++i) {
    gpio_set_level(kScl, 0);
    esp_rom_delay_us(5);
    gpio_set_level(kScl, 1);
    esp_rom_delay_us(5);
  }

  // STOP: SDA low->high while SCL is high, so the freed slave returns to idle
  // rather than sitting half-addressed.
  gpio_set_direction(kSda, GPIO_MODE_OUTPUT_OD);
  gpio_set_level(kSda, 0);
  esp_rom_delay_us(5);
  gpio_set_level(kScl, 1);
  esp_rom_delay_us(5);
  gpio_set_level(kSda, 1);
  esp_rom_delay_us(5);

  // Hand both pins back as inputs so the I2C driver can claim them cleanly.
  gpio_set_direction(kSda, GPIO_MODE_INPUT);
  gpio_set_direction(kScl, GPIO_MODE_INPUT);
}

}  // namespace

bool power_init() {
  i2c_bus_recover();
  if (!expander_init()) return false;
  if (!expander_set_dir_output(kBatCtrlMask | kPeripheralRails)) return false;

  // Drive HIGH to hold the battery rail up once we're booted (see header).
  const bool latched = expander_set_level(kBatCtrlMask, 1);

  // Peripheral rails up BEFORE either panel init touches the panel. The panel's rail is
  // no longer parked (see kParkedRails), so on a normal wake this re-asserts a pin
  // that is already high - but the ordering stays load-bearing for a COLD boot,
  // and for any future change that does park EXIO0: the vendored panel driver has
  // no timeout on its BUSY wait, so talking to an unpowered panel is a hang.
  rails_up();
  delay(kRailSettleMs);
  return latched;
}

void power_rails_off() {
#if CAL_PARK_RAILS
  // One write, both rails, and the panel's is not among them (see kParkedRails).
  // Measured as safe on hardware before this was enabled: see power.h.
  if (!expander_set_level(kParkedRails, 0)) {
    // Worth a line rather than a silent miss - it means this sleep costs the full
    // standby current, which is ~80% of the energy budget.
    Serial.println("[power] rail park FAILED - sleeping with the audio rail up");
  }
#endif
  // CAL_PARK_RAILS off: deliberately a no-op, and the board then draws ~8mA
  // through every deep sleep.
}

void power_note_panel_fault() { s_panel_fault = true; }

bool power_panel_faulted() { return s_panel_fault; }

#ifdef CAL_RAIL_PROBE
namespace {

/* Every I2C device the board is known to carry, so a scan says WHICH chip went
 * away rather than just "something did". The ES8311 can strap to either address;
 * probe both. The RTC and the temp/humidity sensor are the CONTROLS - they sit on
 * the always-on 3V3 rail, so if they stop answering the BUS is broken, whereas a
 * lone ES8311 dropping out just means EXIO1 is its supply. */
struct BusDev {
  uint8_t addr;
  const char *name;
};
constexpr BusDev kBusDevs[] = {
    {0x18, "es8311"},
    {0x19, "es8311'"},
    {0x20, "tca9554"},
    {I2C_RTC_DEV_Address, "rtc"},
    {I2C_SHTC3_DEV_Address, "shtc3"},
};

i2c_master_bus_handle_t probe_bus() {
  I2cMasterBus *bus = I2cMasterBus::requestInstance(ESP32_I2C_SCL_PIN, ESP32_I2C_SDA_PIN,
                                                    ESP32_I2C_DEV_NUM);
  return bus == nullptr ? nullptr : bus->Get_I2cBusHandle();
}

/* Address-probing only proves something ACKs. The ES8311 answering with its rail
 * down could equally be the chip genuinely powered from elsewhere, OR the chip
 * phantom-powered through its own I2C ESD clamps off the bus pull-ups - which
 * would ACK but is not a healthy chip. Reading the chip ID registers separates
 * them: 0xFD/0xFE are ES8311_CHD1/CHD2 and must read 0x83/0x11. */
bool probe_codec_id(uint8_t *id1, uint8_t *id2) {
  i2c_master_bus_handle_t bus = probe_bus();
  if (bus == nullptr) return false;
  static i2c_master_dev_handle_t dev = nullptr;
  if (dev == nullptr) {
    i2c_device_config_t dc = {};
    dc.dev_addr_length = I2C_ADDR_BIT_LEN_7;
    dc.device_address = 0x18;
    dc.scl_speed_hz = 100000;
    if (i2c_master_bus_add_device(bus, &dc, &dev) != ESP_OK) return false;
  }
  uint8_t reg = 0xFD, v1 = 0, v2 = 0;
  if (i2c_master_transmit_receive(dev, &reg, 1, &v1, 1, 200) != ESP_OK) return false;
  reg = 0xFE;
  if (i2c_master_transmit_receive(dev, &reg, 1, &v2, 1, 200) != ESP_OK) return false;
  *id1 = v1;
  *id2 = v2;
  return true;
}

/* One line per scan: who answered. 50ms is generous for an ACK and bounds a dead
 * bus at a quarter-second for the whole sweep. */
void probe_scan(const char *tag) {
  i2c_master_bus_handle_t bus = probe_bus();
  if (bus == nullptr) {
    Serial.printf("[probe]   %-22s NO BUS HANDLE\n", tag);
    return;
  }
  Serial.printf("[probe]   %-22s", tag);
  for (const BusDev &d : kBusDevs) {
    const bool ack = i2c_master_probe(bus, d.addr, 50) == ESP_OK;
    Serial.printf(" %s@0x%02X=%s", d.name, d.addr, ack ? "ACK" : "---");
  }
  uint8_t id1 = 0, id2 = 0;
  if (probe_codec_id(&id1, &id2)) {
    Serial.printf("  es8311-id=0x%02X%02X%s", id1, id2,
                  (id1 == 0x83 && id2 == 0x11) ? "(valid)" : "(BAD)");
  } else {
    Serial.print("  es8311-id=unreadable");
  }
  Serial.println();
}

/* A write the board actually depends on: the LED sits on EXIO4, same chip, same
 * bus. If this starts failing, rail control is gone - which is the whole hazard. */
bool probe_write() {
  static int level = 1;
  level ^= 1;
  return expander_set_level(EXPANDER_PIN(4), level);
}

/* Hold a rail state for `secs`, reporting bus health once a second. Returns the
 * number of seconds in which the expander write FAILED. */
int probe_hold(const char *tag, int secs) {
  int failures = 0;
  for (int t = 1; t <= secs; ++t) {
    delay(1000);
    const bool wrote = probe_write();
    if (!wrote) ++failures;
    i2c_master_bus_handle_t bus = probe_bus();
    const bool exp_ack = bus && i2c_master_probe(bus, 0x20, 50) == ESP_OK;
    Serial.printf("[probe]   %s t+%02ds  tca9554=%s  led-write=%s\n", tag, t,
                  exp_ack ? "ACK" : "---", wrote ? "ok" : "FAIL");
  }
  return failures;
}

}  // namespace

void power_rail_probe() {
  Serial.println("\n[probe] ================ RAIL PROBE ================");
  Serial.println("[probe] EXIO0 (panel) is NEVER touched here - a wedged bus must");
  Serial.println("[probe] not be able to cost us the display. Recovery if it does:");
  Serial.println("[probe] unplug USB *and* the LiPo together (hazards.md #6).");

  /* led_init() has not run yet, so EXIO4 is still an input and every write to it
   * is rejected by the driver before it reaches the bus ("Pin[4] can't set level
   * in input mode"). The first run of this probe reported 43/43 write failures for
   * exactly that reason and wrongly called the bus degraded. Claim the pin here. */
  if (!expander_set_dir_output(EXPANDER_PIN(4))) {
    Serial.println("[probe] WARNING: could not claim EXIO4 as output");
  }

  Serial.println("[probe] stage 0: baseline, all rails up");
  probe_scan("baseline");

  Serial.println("[probe] stage 1: EXIO3 (spare gate) -> LOW");
  expander_set_level(kSpareRail, 0);
  delay(200);
  probe_scan("exio3 low");
  const int f1 = probe_hold("s1", 8);

  Serial.println("[probe] stage 2: EXIO1 (audio) -> LOW   <<< THE SPEAKER SHOULD GO");
  Serial.println("[probe]          SILENT NOW. Meter on the battery lead reads the");
  Serial.println("[probe]          saving. 30 seconds.");
  expander_set_level(kAudioRail, 0);
  delay(200);
  probe_scan("exio1+3 low");
  const int f2 = probe_hold("s2", 30);
  probe_scan("after 30s");

  Serial.println("[probe] stage 3: restoring EXIO1 + EXIO3");
  const bool restored = expander_set_level(kAudioRail | kSpareRail, 1);
  delay(kRailSettleMs);
  probe_scan("restored");
  const int f3 = probe_hold("s3", 5);

  Serial.println("[probe] ---------------- RESULT ----------------");
  Serial.printf("[probe] expander write failures: stage1=%d/8 stage2=%d/30 stage3=%d/5\n",
                f1, f2, f3);
  Serial.printf("[probe] rail restore write: %s\n", restored ? "ok" : "FAILED");
  if (f1 == 0 && f2 == 0 && f3 == 0 && restored) {
    Serial.println("[probe] BUS SURVIVED. Cutting EXIO1/EXIO3 did not cost us the");
    Serial.println("[probe] expander, so rail control is intact across the cut.");
  } else {
    Serial.println("[probe] BUS DEGRADED - see the per-second lines for when.");
  }
  Serial.println("[probe] audio_init() runs next: a click = the codec survived a");
  Serial.println("[probe] cold power cycle, which is the real wake path.");
  Serial.println("[probe] ========================================\n");
  Serial.flush();
}
#endif  // CAL_RAIL_PROBE

void power_off() {
  // Cut the latch. On battery this removes system power; on USB the rail stays
  // up, so this only takes effect once USB is unplugged.
  expander_set_level(kBatCtrlMask, 0);
}

}  // namespace platform
