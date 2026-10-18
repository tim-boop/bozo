# Third-party code

This project is MIT-licensed. It also uses the code below. All of it is
permissive and compatible with the MIT licence. Vendored files are kept as the
upstream shipped them unless noted.

## OneButton

- Upstream: https://github.com/mathertel/OneButton
- Version: 2.6.2
- Author: Matthias Hertel
- Licence: BSD-3-Clause (see `lib/OneButton/LICENSE`)
- Files: `lib/OneButton/src/OneButton.{h,cpp}`, `lib/OneButton/library.json`
- Changes: none.

## waveshare_audio

- Origin: Waveshare ESP32-C6-ePaper-1.54 Arduino examples, `08_Audio_Test`
  (v3.3.0). https://docs.waveshare.com/ESP32-C6-ePaper-1.54
- Files: `lib/waveshare_audio/`
- Changes: `lcd_init.c` dropped (the only esp_lcd/MIPI consumer; not needed
  here). No other edits.
- Licence: mixed, kept per file.
  - Apache-2.0: 31 files carry an `SPDX-License-Identifier: Apache-2.0` header.
  - ESPRESSIF MIT License: `codec_board/codec_board.h`,
    `codec_board/codec_init.h`, `codec_board/drv/tca9554.c`,
    `codec_board/drv/tca9554.h`.
  - Nine files carry no per-file header and are distributed as part of the same
    Apache-2.0 example: `codec_board/board_cfg.h`, `codec_board/cfg_parse.c`,
    `codec_board/codec_board.c`, `codec_board/codec_init.c`,
    `codec_board/dummy_codec.c`, `codec_board/dummy_codec.h`,
    `codec_board/library.json`, `port_i2c.cpp`, `port_i2c.h`.
  - Full texts: `lib/waveshare_audio/LICENSE.Apache-2.0` and
    `lib/waveshare_audio/LICENSE.ESPRESSIF-MIT`; `LICENSE` is the index.

## Waveshare board support files

These are derived from the same Waveshare example tree. They carry no per-file
licence header and are treated as part of that Apache-2.0 example distribution.

- `src/platform/epaper_config.h`
- `src/platform/port_display.{h,cpp}`
- `src/platform/port_lvgl.{h,cpp}`
- `lib/lv_conf.h`

`port_display.cpp` is reformatted for this project; `epaper_config.h`,
`port_lvgl.*` and `lv_conf.h` are close to or identical to the vendor versions.
The project's own wrappers live in `src/platform/`.

## LVGL

- Upstream: https://github.com/lvgl/lvgl
- Version: 9.3.0
- Licence: MIT
- Not committed. `tools/fetch_lvgl.sh` downloads the upstream release into
  `lib/lvgl/` (git-ignored), which is where `lib/lv_conf.h` expects to find it.

## ArduinoJson

- Upstream: https://github.com/bblanchon/ArduinoJson
- Version: ^7.0
- Licence: MIT
- Not committed. Fetched by PlatformIO from `lib_deps` in `platformio.ini`.
