# Vendor reference

The board is the **Waveshare ESP32-C6-ePaper-1.54**.

- Product wiki: https://docs.waveshare.com/ESP32-C6-ePaper-1.54
- Schematic: `docs/04_Schematic/ESP32-C6-ePaper-1.54-Schematic.pdf`

Waveshare's example projects are not kept in this repo. Download them from the
wiki if you need them; they are the source for the board-support code here.

| Local source | Derived from |
| --- | --- |
| `src/platform/epaper_config.h` | Arduino examples (`epaper_config.h`) |
| `src/platform/port_display.{h,cpp}` | Arduino `07_BATT_PWR_Test` / `08_Audio_Test` |
| `src/platform/port_lvgl.{h,cpp}` | Arduino `07_BATT_PWR_Test` / `08_Audio_Test` |
| `lib/waveshare_audio/` | Arduino `08_Audio_Test` (v3.3.0), minus `lcd_init.c` |
| `lib/lv_conf.h` | LVGL 9 configuration from the Arduino examples |

Licensing and exact changes are recorded in `THIRD_PARTY.md`. The panel driver
in `port_display.cpp` was reformatted; the rest is close to what the vendor
shipped. The factory test image is not included — get it from the wiki.
