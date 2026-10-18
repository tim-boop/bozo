#include "model/pairing.h"

namespace model {

PairingViewModel pairing_view(bool pairing_open, PairingLink link,
                              const char *stored_name) {
  PairingViewModel vm;

  // Down and "a phone is here" both say something true regardless of the
  // open/closed toggle: the controller not coming up isn't something the
  // toggle can fix, and a peer that already got in stays in whether or not
  // new bonds are still being accepted.
  if (link == PairingLink::Down) {
    vm.badge = "NO BT";
  } else if (link == PairingLink::Connected || link == PairingLink::Bonded) {
    vm.badge = "CONNECTED";
  } else {
    vm.badge = pairing_open ? "PAIRING" : "OFF";
  }

  vm.phone_name =
      (stored_name != nullptr && stored_name[0] != '\0') ? stored_name : "NO DEVICE";
  return vm;
}

}  // namespace model
