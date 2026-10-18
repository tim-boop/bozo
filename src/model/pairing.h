#ifndef MODEL_PAIRING_H
#define MODEL_PAIRING_H

#include <stdint.h>

namespace model {

/* A coarser view of the BLE link than the transport needs internally - just
 * enough for the pairing screen's one-word badge. Mirrors
 * platform::BleLinkState, but model/ may not include platform/, so app/ maps
 * between the two. */
enum class PairingLink : uint8_t {
  Down,         // controller never came up
  Advertising,  // up, nobody connected
  Connected,    // connected, SM handshake not finished
  Bonded,       // encrypted and bonded
};

/* Everything the pairing screen's badge and name flag need, computed from
 * the link state, the open/closed toggle, and the stored phone name. Pure -
 * no BLE, no LVGL, no NVS. */
struct PairingViewModel {
  const char *badge;       // "PAIRING" / "OFF" / "CONNECTED" / "NO BT"
  const char *phone_name;  // the stored name, or "NO DEVICE"
};

/* `stored_name` is the phone's name as persisted from CONFIG, or nullptr/
 * empty if none has ever arrived. */
PairingViewModel pairing_view(bool pairing_open, PairingLink link,
                              const char *stored_name);

}  // namespace model

#endif  // MODEL_PAIRING_H
