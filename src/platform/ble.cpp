#include "platform/ble.h"

#include <Arduino.h>  // millis()
#include <BLE2902.h>
#include <BLECharacteristic.h>
#include <BLEDevice.h>
#include <BLESecurity.h>
#include <BLEServer.h>
#include <BLEService.h>
#include <BLEUtils.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

namespace platform {

namespace {

/* Generated once and NEVER regenerated: a paired phone finds the service by UUID,
 * so changing these orphans every paired board. Mirrors
 * companion/src/protocol/constants.ts. */
constexpr char kServiceUuid[] = "3814cb82-fa8f-4170-afa2-047718185ff7";
constexpr char kWindowUuid[] = "49bd6dc9-afc5-4d50-a195-79aee2246308";
constexpr char kRequestUuid[] = "e2705e58-d9ed-4f68-b51a-689951e41ad0";
constexpr char kStatusUuid[] = "b7054d4c-bb3b-4e06-9f10-0c23eb3655fc";
constexpr char kConfigUuid[] = "a3e08259-ba7e-48a5-a941-2fb3913f4697";
constexpr char kDigestUuid[] = "8ad47edb-2960-408a-bbfc-e1c2b8573d37";
constexpr char kNoteUpUuid[] = "c4f19a10-7b2e-46b9-8f41-91d3a8e41006";
constexpr char kNoteDownUuid[] = "c4f19a11-7b2e-46b9-8f41-91d3a8e41007";

/* Frame header: opcode, flags, seq, reserved. The reserved byte is what keeps the
 * payload 4-byte aligned, so the C6 can memcpy out of it without a fixup. */
constexpr size_t kHeader = 4;
constexpr size_t kPayloadMaxNominal = 240;
constexpr uint8_t kFlagFirst = 0x01;
constexpr uint8_t kFlagLast = 0x02;

constexpr uint16_t kWantMtu = 247;

BLEServer *g_server = nullptr;
BLECharacteristic *g_request = nullptr;
BLECharacteristic *g_status = nullptr;
BLECharacteristic *g_digest = nullptr;
BLECharacteristic *g_note_up = nullptr;

BleInboundFn g_inbound = nullptr;
bool g_up = false;
volatile bool g_connected = false;
volatile bool g_bonded = false;  // set once onAuthenticationComplete lands
volatile uint32_t g_last_activity = 0;
volatile uint16_t g_mtu = 23;  // the pre-negotiation ATT default

/* Gates onConfirmPIN() only - see ble_set_pairing_open(). Starts open, the
 * same unconditional accept this file always had before app/ had a boot
 * default to push. */
volatile bool g_pairing_open = true;
volatile uint16_t g_conn_handle = 0;  // captured in onConnect, for disconnect()

/* True only inside ble_end(), between asking the peer to go away and the
 * controller actually stopping. Read by onDisconnect so the teardown's own
 * disconnect doesn't re-arm the advertiser. */
volatile bool g_stopping = false;
/* Set by onDisconnect, cleared by ble_end() before it asks. A DEDICATED flag and
 * not a re-read of getConnectedCount(): the library's own bookkeeping is not
 * guaranteed to have dropped the connection by the time it calls us, so deriving
 * "has it gone?" from the count can report a disconnect that already happened as
 * a timeout - and the timeout path is the one that crashes. */
volatile bool g_peer_gone = false;

/* ONE reassembly buffer for both write characteristics.
 *
 * One is enough because the phone writes strictly serially - it awaits each frame
 * before sending the next - and both writes land on the same NimBLE host task, so
 * they cannot interleave. Keyed by opcode anyway: a frame whose opcode differs
 * from the transfer in progress resets it, which is the same rule the phone's
 * reassembler applies and turns an unexpected interleave into one re-send rather
 * than a spliced message. */
uint8_t g_rx[kBleMessageMax];
size_t g_rx_len = 0;
uint8_t g_rx_op = 0;
uint8_t g_rx_next_seq = 0;
bool g_rx_open = false;

/* Notify frames are built here rather than on the caller's stack: ble_notify is
 * called from the loop task, which also carries a ~1.6KB EventList. */
uint8_t g_tx[kHeader + kPayloadMaxNominal];

SemaphoreHandle_t g_tx_mux = nullptr;

void note_activity() { g_last_activity = millis(); }

/* Largest payload we may put in one notification. Three bytes of the MTU go to the
 * ATT header and four to ours. Clamped to the nominal so both sides agree on the
 * ceiling even when a phone negotiates something enormous. */
size_t payload_max() {
  const uint16_t mtu = g_mtu;
  if (mtu <= 3 + kHeader) return 0;
  const size_t room = (size_t)(mtu - 3) - kHeader;
  return room < kPayloadMaxNominal ? room : kPayloadMaxNominal;
}

void rx_reset() {
  g_rx_len = 0;
  g_rx_op = 0;
  g_rx_next_seq = 0;
  g_rx_open = false;
}

/* Feed one inbound frame. Any gap, duplicate, opcode change mid-transfer or
 * missing FIRST resets the whole transfer instead of trying to patch it: once
 * assembled, a partial window is indistinguishable from a real one, and the CRC is
 * the only thing between a dropped frame and a panel wearing a corrupted day until
 * its next wake. Resetting costs one re-send. */
void rx_frame(const uint8_t *f, size_t len, BleChannel expect) {
  note_activity();
  if (len < kHeader) return;

  const uint8_t op = f[0];
  const uint8_t flags = f[1];
  const uint8_t seq = f[2];
  const uint8_t *payload = f + kHeader;
  const size_t plen = len - kHeader;

  // A frame on the wrong characteristic is a protocol error, not a routing hint.
  if (op != (uint8_t)expect) {
    rx_reset();
    return;
  }

  if (flags & kFlagFirst) {
    rx_reset();
    g_rx_open = true;
    g_rx_op = op;
  } else if (!g_rx_open) {
    return;  // mid-transfer frame with no FIRST seen; wait for a restart
  }

  if (op != g_rx_op || seq != g_rx_next_seq) {
    rx_reset();
    return;
  }
  if (g_rx_len + plen > sizeof(g_rx)) {
    // Longer than anything the phone is allowed to send. Drop the transfer rather
    // than store a prefix of it - see the note on kBleMessageMax.
    Serial.printf("[ble] oversize transfer (%u bytes) dropped\n",
                  (unsigned)(g_rx_len + plen));
    rx_reset();
    return;
  }

  memcpy(g_rx + g_rx_len, payload, plen);
  g_rx_len += plen;
  g_rx_next_seq++;

  if (!(flags & kFlagLast)) return;

  const size_t total = g_rx_len;
  const uint8_t opcode = g_rx_op;
  rx_reset();
  if (g_inbound != nullptr) g_inbound((BleChannel)opcode, g_rx, total);
}

class WriteSink : public BLECharacteristicCallbacks {
 public:
  explicit WriteSink(BleChannel ch) : ch_(ch) {}
  void onWrite(BLECharacteristic *c) override {
    rx_frame(c->getData(), c->getLength(), ch_);
  }

 private:
  BleChannel ch_;
};

WriteSink g_window_sink(BleChannel::Window);
WriteSink g_config_sink(BleChannel::Config);
WriteSink g_note_down_sink(BleChannel::NoteDown);

/* Diagnostic only: the vendored BLE library stays silent about the SM
 * (pairing/bonding) handshake unless a BLESecurityCallbacks instance is
 * registered - BLE_GAP_EVENT_ENC_CHANGE and friends are handled internally
 * but never logged without one. Without this, an SM procedure that never
 * completes is indistinguishable from one that fails outright: both just
 * produce silence. */
class SecurityEvents : public BLESecurityCallbacks {
 public:
  bool onSecurityRequest() override {
    Serial.println("[ble] security request");
    return true;
  }

  void onAuthenticationComplete(ble_gap_conn_desc *desc) override {
    if (desc == nullptr) {
      Serial.println("[ble] authentication complete: no conn desc");
      return;
    }
    Serial.printf(
        "[ble] authentication complete: encrypted=%u authenticated=%u bonded=%u "
        "key_size=%u\n",
        (unsigned)desc->sec_state.encrypted, (unsigned)desc->sec_state.authenticated,
        (unsigned)desc->sec_state.bonded, (unsigned)desc->sec_state.key_size);
    // Fires on every connect once encryption completes, whether this is a fresh
    // pairing or an existing bond being reused - either way it's the truth for
    // ble_link_state(), which is what the pairing axis's status splash reads.
    g_bonded = desc->sec_state.bonded;
  }

  /* THE fix: NimBLE's BLE_SM_IOACT_NUMCMP action reaches this even under Just
   * Works (mitm=false) - it's how the library asks "does the app consent to
   * this pairing," not a real PIN. Without a BLESecurityCallbacks registered
   * at all, the library defaults numcmp_accept to 0 and silently rejects every
   * pairing attempt - no log, no error, just an Android-side SMP_RSP_TIMEOUT
   * ~30s later.
   *
   * Also the pairing toggle's gate (see ble_set_pairing_open):
   * g_pairing_open == true is the same unconditional accept this always did
   * (mitm=false means there is nothing to actually compare); false rejects a
   * NEW bond. This assumes a bonded phone reconnecting re-establishes
   * encryption from its stored LTK without running an SM procedure at all -
   * i.e. this callback should not fire for it. Re-check on hardware, and fall
   * back to onSecurityRequest if it's wrong. */
  bool onConfirmPIN(uint32_t pin) override {
    Serial.printf("[ble] onConfirmPIN(%06u) - %s\n", (unsigned)pin,
                  g_pairing_open ? "accepting" : "rejecting (pairing closed)");
    return g_pairing_open;
  }

  // Not expected under BLE_HS_IO_NO_INPUT_OUTPUT, but log rather than silently
  // mishandle it if it ever fires.
  uint32_t onPassKeyRequest() override {
    Serial.println("[ble] unexpected onPassKeyRequest");
    return 0;
  }

  void onPassKeyNotify(uint32_t pass_key) override {
    Serial.printf("[ble] unexpected onPassKeyNotify(%06u)\n", (unsigned)pass_key);
  }
};

SecurityEvents g_security_events;

class ServerEvents : public BLEServerCallbacks {
 public:
  void onConnect(BLEServer *s, ble_gap_conn_desc *desc) override {
    // Needed by ble_set_pairing_open() to disconnect an unbonded peer on
    // close - BLEServer::disconnect() takes the handle, not a descriptor.
    g_conn_handle = (desc != nullptr) ? desc->conn_handle : 0;
    g_connected = true;
    g_bonded = false;  // this connection hasn't finished its own handshake yet
    g_mtu = 23;        // renegotiated per connection; onMtuChanged corrects it
    rx_reset();
    note_activity();
    Serial.printf("[ble] connected (%u peer%s)\n", (unsigned)s->getConnectedCount(),
                  s->getConnectedCount() == 1 ? "" : "s");
  }

  void onDisconnect(BLEServer *s, ble_gap_conn_desc *desc) override {
    (void)desc;
    g_connected = s->getConnectedCount() > 0;
    g_peer_gone = true;
    rx_reset();
    note_activity();
    // Not during ble_end(): the disconnect we are seeing is the one IT asked for,
    // and re-arming the advertiser on the way to deep sleep would both undo the
    // shutdown and race the deinit that follows.
    if (g_stopping) {
      Serial.println("[ble] disconnected - shutting down");
      return;
    }
    Serial.println("[ble] disconnected - advertising again");
    // Advertising stops on connect and is NOT resumed automatically. Without this
    // a single sync would be the last one until the next reboot.
    BLEDevice::startAdvertising();
  }

  void onMtuChanged(BLEServer *s, ble_gap_conn_desc *desc, uint16_t mtu) override {
    (void)s;
    (void)desc;
    g_mtu = mtu;
    Serial.printf("[ble] mtu=%u (payload %u)\n", (unsigned)mtu, (unsigned)payload_max());
  }
};

ServerEvents g_server_events;

BLECharacteristic *chan_char(BleChannel ch) {
  switch (ch) {
    case BleChannel::Request:
      return g_request;
    case BleChannel::Status:
      return g_status;
    case BleChannel::Digest:
      return g_digest;
    case BleChannel::NoteUp:
      return g_note_up;
    default:
      return nullptr;  // Window / Config / NoteDown are inbound-only
  }
}

}  // namespace

bool ble_begin(const char *device_name, BleInboundFn on_message) {
  if (g_up) return true;

  g_inbound = on_message;
  if (g_tx_mux == nullptr) g_tx_mux = xSemaphoreCreateMutex();

  if (!BLEDevice::init(device_name)) {
    Serial.println("[ble] controller init FAILED - running from cache only");
    return false;
  }
  // Ask for the big MTU up front: a 247-byte ATT means a typical day-window is two
  // frames instead of nine, which is most of the radio time in a sync.
  BLEDevice::setMTU(kWantMtu);

  /* Bond, encrypt, no passkey. The board has no display, so "just works" is the
   * only pairing model available to it; LE Secure Connections still gives an
   * encrypted link, and the bond means later syncs skip the handshake. */
  BLESecurity::setAuthenticationMode(/*bonding=*/true, /*mitm=*/false, /*sc=*/true);
  BLESecurity::setCapability(BLE_HS_IO_NO_INPUT_OUTPUT);
  BLEDevice::setSecurityCallbacks(&g_security_events);

  g_server = BLEDevice::createServer();
  g_server->setCallbacks(&g_server_events);

  BLEService *svc = g_server->createService(kServiceUuid);

  /* The two inbound characteristics require an ENCRYPTED link, which is what makes
   * the phone bond before it can push a calendar. The notify channels deliberately
   * do not: they carry day hashes, a battery percentage and a date range, and
   * requiring encryption on them would mean the board could not even say "I have
   * nothing" to an unbonded phone. */
  BLECharacteristic *window =
      svc->createCharacteristic(kWindowUuid, BLECharacteristic::PROPERTY_WRITE |
                                                 BLECharacteristic::PROPERTY_WRITE_ENC);
  window->setCallbacks(&g_window_sink);

  BLECharacteristic *config =
      svc->createCharacteristic(kConfigUuid, BLECharacteristic::PROPERTY_WRITE |
                                                 BLECharacteristic::PROPERTY_WRITE_ENC);
  config->setCallbacks(&g_config_sink);

  BLECharacteristic *note_down =
      svc->createCharacteristic(kNoteDownUuid, BLECharacteristic::PROPERTY_WRITE |
                                                   BLECharacteristic::PROPERTY_WRITE_ENC);
  note_down->setCallbacks(&g_note_down_sink);

  g_request = svc->createCharacteristic(kRequestUuid, BLECharacteristic::PROPERTY_NOTIFY);
  g_status = svc->createCharacteristic(kStatusUuid, BLECharacteristic::PROPERTY_NOTIFY);
  g_digest = svc->createCharacteristic(kDigestUuid, BLECharacteristic::PROPERTY_NOTIFY);
  g_note_up = svc->createCharacteristic(kNoteUpUuid, BLECharacteristic::PROPERTY_NOTIFY);

  svc->start();

  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(kServiceUuid);
  adv->setScanResponse(true);
  /* ~200ms-400ms. Fast enough that the phone finds the board inside the few
   * seconds a wake gives it, slow enough to stay in single-digit mA - which is the
   * entire reason this link exists instead of WiFi. */
  adv->setMinInterval(0x140);
  adv->setMaxInterval(0x280);
  BLEDevice::startAdvertising();

  g_up = true;
  note_activity();
  Serial.printf("[ble] advertising as \"%s\"\n", device_name);
  return true;
}

/* How long ble_end() waits for a peer to actually go away. A disconnect completes
 * within a connection interval or two; this is a backstop, not a budget. Spending
 * it is strictly cheaper than the alternative (see the crash note below), and the
 * common case returns in well under it. */
constexpr uint32_t kDisconnectWaitMs = 2000;

void ble_end() {
  if (!g_up) return;
  g_up = false;
  rx_reset();
  g_stopping = true;
  BLEDevice::stopAdvertising();

  /* Disconnect any active peer and wait for onDisconnect before calling deinit().
   * BLEDevice::deinit() runs ble_hs_stop(), which synthesizes a disconnect callback
   * into BLEServer::handleGATTServerEvent after the BLEServer instance has already
   * been destroyed (use-after-free on BLEServer's connection map). */
  if (g_connected && g_server != nullptr) {
    g_peer_gone = false;
    g_server->disconnect(g_conn_handle);
    const uint32_t start = millis();
    while (!g_peer_gone && millis() - start < kDisconnectWaitMs) delay(10);
    if (!g_peer_gone) {
      Serial.println("[ble] peer did not hang up in time - teardown may fault");
    }
  }
  g_connected = false;

  // release_memory: hand the controller's heap back. A wake is a fresh boot, so
  // there is nothing to preserve, and this is the whole point of stopping.
  BLEDevice::deinit(true);
  g_stopping = false;
  g_server = nullptr;
  g_request = g_status = g_digest = g_note_up = nullptr;
  Serial.println("[ble] controller down");
}

bool ble_connected() { return g_up && g_connected; }

bool ble_up() { return g_up; }

BleLinkState ble_link_state() {
  if (!g_up) return BleLinkState::Down;
  if (!g_connected) return BleLinkState::Advertising;
  return g_bonded ? BleLinkState::Bonded : BleLinkState::Connected;
}

void ble_set_pairing_open(bool open) {
  g_pairing_open = open;
  // A peer that is connected but hasn't bonded yet is a pairing in progress -
  // closing must stop it rather than let it complete behind the toggle. A
  // bonded peer (g_bonded) is left alone: it's not a NEW bond, it's the
  // reconnect the toggle was never meant to block.
  if (!open && g_connected && !g_bonded && g_server != nullptr) {
    Serial.println("[ble] pairing closed - disconnecting unbonded peer");
    g_server->disconnect(g_conn_handle);
  }
}

uint32_t ble_last_activity_ms() { return g_last_activity; }

bool ble_notify(BleChannel ch, const uint8_t *data, size_t len) {
  if (!g_up || !g_connected) return false;
  BLECharacteristic *c = chan_char(ch);
  if (c == nullptr || len > kBleMessageMax) return false;

  const size_t chunk = payload_max();
  if (chunk == 0) return false;

  // One notify at a time: the frame buffer and the characteristic's value are both
  // shared, and two tasks interleaving frames would splice two messages together.
  if (g_tx_mux != nullptr && xSemaphoreTake(g_tx_mux, pdMS_TO_TICKS(500)) != pdTRUE) {
    return false;
  }

  const size_t frames = len == 0 ? 1 : (len + chunk - 1) / chunk;
  for (size_t i = 0; i < frames; i++) {
    const size_t off = i * chunk;
    const size_t n = (len - off) < chunk ? (len - off) : chunk;
    g_tx[0] = (uint8_t)ch;
    g_tx[1] = (uint8_t)((i == 0 ? kFlagFirst : 0) | (i + 1 == frames ? kFlagLast : 0));
    g_tx[2] = (uint8_t)(i & 0xff);
    g_tx[3] = 0;
    if (n > 0) memcpy(g_tx + kHeader, data + off, n);
    c->setValue(g_tx, kHeader + n);
    c->notify();
  }

  if (g_tx_mux != nullptr) xSemaphoreGive(g_tx_mux);
  return true;
}

}  // namespace platform
