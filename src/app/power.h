#pragma once

#include "app/nav.h"
#include "data/ble_wire.h"
#include "platform/sleep.h"

namespace app {

// First battery read at boot: seeds low-batt + interactive, logs the wake.
void power_boot_reading(platform::WakeCause cause);

// Sample the battery on a slow cadence during the interactive loop.
void power_battery_tick();

// Reset the idle timer; call on any user or BLE activity.
void power_note_activity();

// Mark whether this wake is user-driven (vs a background sync).
void power_set_interactive(bool on);

// True when the board believes it is on USB power.
bool power_on_usb();

// On battery: has the idle window lapsed with nothing left to do?
bool power_should_sleep(const NavState &nav);

// Persist, paint the resting image, then deep-sleep; never returns on battery.
void power_go_to_sleep(const NavState &nav);

// Spend idle gaps in light sleep while staying button-responsive.
void power_idle_light_sleep(const NavState &nav);

// Show a splash, wait for the glass, then cut power; ends on battery.
void power_shutdown(const char *msg);

// Assemble the status struct the phone reads over BLE.
data::BleStatus power_ble_status(const NavState &nav);

}  // namespace app
