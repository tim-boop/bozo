#ifndef PLATFORM_HAL_H
#define PLATFORM_HAL_H

#include <stdint.h>

namespace platform {

/* Brings the board up to the point where the UI can draw: initialises the
 * e-paper panel and LVGL (display, buffers, tick timer, and the LVGL FreeRTOS
 * task). After this returns, take the LVGL lock before touching any lv_* object
 * (see port_lvgl.h / ARCHITECTURE.md "Runtime / threading model").
 *
 * This is the single wrapper over the vendored port_* driver code; the rest of
 * the app never calls the vendor functions directly. */
void hal_init();

/* Panel-settled barrier.
 *
 * Rendering is ASYNCHRONOUS with respect to the glass: building lv_* objects
 * only marks the screen dirty, and the actual e-paper write (~1.5s of SPI plus a
 * BUSY-pin wait) happens later on the LVGL task. Anything that STOPS THE CPU -
 * deep sleep, cutting the battery rail - must therefore wait for the write to
 * land, or it kills the panel driver mid-waveform and leaves a torn or blank
 * image on screen until the next refresh (an hour, on the sleep cadence).
 *
 * Usage: snapshot hal_flush_count() BEFORE dirtying the screen, then wait for it
 * to move. Counting completed flushes rather than using a flag keeps this
 * race-free without a lock, and the timeout means a wedged LVGL task degrades to
 * a late sleep instead of a hang. Deliberately NOT used on the interactive render
 * path - button presses should return immediately and let the refresh trail. */
uint32_t hal_flush_count();
bool hal_wait_for_flush(uint32_t since, uint32_t timeout_ms);

/* Put the SSD1681 panel into deep sleep and float its SPI/control pins as
 * pull-less inputs before entering deep sleep (call after hal_wait_for_flush()). */
void hal_panel_sleep();

/* Issue a hardware reset pulse and poll BUSY with a timeout.
 *
 * Must return true before calling hal_init(): the vendored PortDisplay_Init()
 * configures BUSY with an internal pull-up and calls read_busy() with no
 * timeout while holding the LVGL mutex, so an unpowered or unreset panel
 * deadlocks the device. */
bool hal_panel_wait_ready(uint32_t timeout_ms);

}  // namespace platform

#endif  // PLATFORM_HAL_H
