#include "platform/panel_boot.h"

#include <Arduino.h>

#include "platform/port_display.h"

/* Vendored seam: compose both sequences from port_display's exported calls;
 * never edit port_display.cpp. The warm sequence is provisional pending the
 * retention experiment in docs/project_notes/warm_wake.md. */

namespace platform {

void panel_boot_cold() { PortLvgl_Start_Init(); }

void panel_boot_warm() {
  Serial.println("[panel] warm init (RAM retained, no clear/base image)");
  PortDisplay_Init();
  EPD_Init();
  EPD_Init_Partial();
}

}  // namespace platform
