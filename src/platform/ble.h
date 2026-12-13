#ifndef PLATFORM_BLE_H
#define PLATFORM_BLE_H

#include <stddef.h>
#include <stdint.h>

namespace platform {

/* The BLE link to the companion phone - the transport ONLY.
 *
 * This file knows about connections, characteristics, MTUs and frames. It knows
 * nothing about calendars: a reassembled message leaves here as bytes and is
 * parsed by data/ble_wire.h. That split is the same one platform/net makes for
 * HTTPS, and it exists so the wire format can be unit-tested against the phone's
 * mirror (companion/src/protocol) without a Bluetooth stack in the way.
 *
 * See docs/project_notes/ble_companion.md for the format and the reasoning.
 *
 * THREADING. Writes from the phone arrive on the NimBLE host task, which has a
 * 5KB stack. The inbound callback therefore runs THERE, not on the loop task, and
 * must be quick and allocation-free - a memcpy under a mutex, never a fetch, a
 * paint, or anything that takes the LVGL lock. Notifications go the other way and
 * may be sent from any task.
 *
 * POWER. The controller draws real current, so ble_end() must be called before
 * the CPU stops. app/power_ledger measures TIME, not current, so a radio left
 * running through a deep sleep looks perfectly healthy in the ledger and simply
 * flattens the cell. */

/* One channel per characteristic. The value doubles as the frame opcode, so a
 * frame arriving on the wrong characteristic is detectable rather than silently
 * mis-parsed. Mirrors companion/src/protocol/constants.ts `Opcode`. */
enum class BleChannel : uint8_t {
  Window = 0x01,    // write   phone  -> device: a slot's day window
  Request = 0x02,   // notify  device -> phone : "send me these days"
  Status = 0x03,    // notify  device -> phone : battery / firmware / active slot
  Config = 0x04,    // write   phone  -> device: the clock and the slot names
  Digest = 0x05,    // notify  device -> phone : the hashes we already hold
  NoteUp = 0x06,    // notify  device -> phone : note manifest and audio chunks
  NoteDown = 0x07,  // write   phone  -> device: chunk requests, ACK, transcript
};

/* The largest message either direction: MAX_WINDOW_BYTES (2048) plus the 10-byte
 * WINDOW header, rounded up. Mirrors companion/src/protocol/constants.ts - the
 * phone trims a window to fit this, so a message that exceeds it is a bug or a
 * corrupt transfer, and is dropped rather than partially stored. */
constexpr size_t kBleMessageMax = 2064;

/* Called with each COMPLETE reassembled inbound message, on the NimBLE host task.
 * `data` points at platform/ble's own static buffer and is only valid for the
 * duration of the call - copy anything you need to keep. */
using BleInboundFn = void (*)(BleChannel ch, const uint8_t *data, size_t len);

/* Bring the GATT server up and start advertising. Idempotent; returns false if
 * the controller could not be initialised (in which case nothing else here does
 * anything, and the device simply runs on whatever it has cached).
 *
 * Bonding is requested with LE Secure Connections and no IO capability
 * ("just works") - the board has no display to show a passkey on. The two WRITE
 * characteristics require an encrypted link, so the phone's first CONFIG write is
 * what triggers pairing; the notify direction carries only hashes and battery
 * level until then. */
bool ble_begin(const char *device_name, BleInboundFn on_message);

/* Stop advertising, drop any connection, and release the controller. Safe to call
 * when never begun. MUST run before deep sleep or a rail cut. */
void ble_end();

/* True while a phone is connected. This is the BLE build's answer to
 * net_online(): it is what tells the app whether a day it does not hold is
 * "still syncing" or "nobody here to ask". */
bool ble_connected();

/* True while the controller is up and advertising, whether or not anyone is
 * attached. Distinct from ble_connected() because the thing that has to stay
 * powered is the RADIO, not the link: a phone can only ever reach us by
 * answering an advertisement, so "nobody is connected" is exactly when we most
 * need to be listenable. app::idle_light_sleep() gates on this - see the note
 * there for why light sleep and BLE cannot coexist on this chip. */
bool ble_up();

/* A coarser view of the same link, for the pairing axis's live status splash
 * (app::paint_pairing()) - ble_connected() alone can't distinguish "nobody's
 * here" from "someone's here but hasn't bonded yet". */
enum class BleLinkState : uint8_t {
  Down,         // controller never came up
  Advertising,  // up, nobody connected
  Connected,    // a phone is connected but the SM handshake hasn't finished
  Bonded,       // encrypted and bonded - a sync can happen
};
BleLinkState ble_link_state();

/* Gate BONDING only. Advertising
 * keeps running either way: BLE is the only data path here, and even an
 * already-bonded phone needs it to reconnect, so stopping it would freeze the
 * calendar at its last snapshot. This only decides whether a NEW bond may
 * complete (onConfirmPIN() accepts when open, rejects when closed).
 *
 * Closing disconnects a peer that is connected but not yet bonded, so a bond
 * in progress can't complete behind the toggle; an already-bonded peer is
 * left alone. Starts open, matching the unconditional accept this file had
 * before the toggle existed - app/ pushes the real boot default once it has
 * computed it (see NavState::pairing_open). */
void ble_set_pairing_open(bool open);

/* Frame `data` and notify it on `ch`. False if nobody has subscribed, if the
 * channel is not a notify channel, or if the message is over-long.
 *
 * Frames are sized from the NEGOTIATED MTU rather than the 244-byte nominal, so a
 * phone that agreed a smaller MTU gets short frames instead of silently truncated
 * ones. The phone's reassembler concatenates payloads and does not care how long
 * each was, which is what makes that safe. */
bool ble_notify(BleChannel ch, const uint8_t *data, size_t len);

/* millis() of the last inbound frame or connection event, or 0 if there has never
 * been one. The app uses this to hold deep sleep off while a sync is mid-flight -
 * sleeping through a transfer costs the phone its whole advertise window. */
uint32_t ble_last_activity_ms();

}  // namespace platform

#endif  // PLATFORM_BLE_H
