#ifndef PLATFORM_PANEL_BOOT_H
#define PLATFORM_PANEL_BOOT_H

namespace platform {

/* Panel-controller bring-up, split from the LVGL port so a deep-sleep wake can
 * keep the image already in the SSD1681's RAM. Both functions call vendored
 * port_display symbols directly; the vendored files stay verbatim. */

/* Full controller init: reset, init, white base image, partial-mode setup. This
 * is the existing cold-boot path and clears the glass. */
void panel_boot_cold();

/* Warm controller init: SPI/port setup, full init commands, then partial-mode
 * setup, WITHOUT EPD_Clear() or EPD_DisplayPartBaseImage(). The caller must have
 * established that the panel was left valid across sleep. */
void panel_boot_warm();

}  // namespace platform

#endif  // PLATFORM_PANEL_BOOT_H
