/* The only file in the app that names react-native-ble-plx.
 *
 * Same seam as the firmware's platform/ layer: everything above here talks to
 * BleTransport, so sync.ts stays runnable under `node --test` against a fake board
 * (src/ble/sync.test.ts), which is the only way to test a Bluetooth flow without a
 * phone and a charged device in the room.
 *
 * ble-plx speaks base64 for characteristic values; this file is where that stops.
 * Nothing above it sees a string. */

import { BleErrorCode, BleManager, type Device, type Subscription } from 'react-native-ble-plx';
import { Buffer } from 'buffer';
import { Linking, PermissionsAndroid, Platform, type Permission } from 'react-native';

import {
  CHAR_DIGEST,
  CHAR_NOTE_UP,
  CHAR_REQUEST,
  CHAR_STATUS,
  FRAME_HEADER,
  FRAME_PAYLOAD_MAX,
  SERVICE_UUID,
} from '../protocol/constants.ts';
import type { BleTransport, FoundDevice, NotifyHandler, SyncLog } from './transport.ts';

/* One manager for the process. ble-plx spins up a native BluetoothAdapter per
 * instance, and two of them race each other's scans. */
let manager: BleManager | null = null;
export function bleManager(): BleManager {
  if (!manager) manager = new BleManager();
  return manager;
}

/** Is Bluetooth actually usable right now? Distinguishes "off" from "unauthorised". */
export async function bleState(): Promise<string> {
  return await bleManager().state();
}

/** Android splits this by version: up to API 30 a scan needs ACCESS_FINE_LOCATION
 *  (COARSE stopped being enough in Android 10), from 31 the runtime pair
 *  BLUETOOTH_SCAN and BLUETOOTH_CONNECT. app.json declares scan neverForLocation,
 *  so 31+ never asks for location. iOS prompts from Info.plist on first use. */
export type BlePermission = 'granted' | 'denied' | 'blocked';

const scanPermissions = (): Permission[] =>
  Number(Platform.Version) >= 31
    ? [
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];

/* 'blocked' is a one-shot signal. Android reports "don't ask again" in the same
 * reply as a plain denial, and after that the dialog never reappears - so the one
 * time it can be acted on is the moment it is returned. */
export async function ensureBlePermission(): Promise<BlePermission> {
  if (Platform.OS !== 'android') return 'granted';
  const wanted = scanPermissions();
  const granted = await PermissionsAndroid.requestMultiple(wanted);
  const results = wanted.map((p) => granted[p]);
  if (results.every((r) => r === PermissionsAndroid.RESULTS.GRANTED)) return 'granted';
  return results.some((r) => r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)
    ? 'blocked'
    : 'denied';
}

/** The standing link reconnects by known id and never scans, so only CONNECT gates
 *  it - and on API 30 and below nothing runtime-requested is needed at all. */
export async function checkLinkPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return true;
  return await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
}

/** Says what the user has to change; the OS prompt is the only thing that can fix it. */
export function blePermissionMessage(permission: BlePermission): string {
  return permission === 'blocked'
    ? 'Android has stopped asking. Allow Nearby devices (Android 12+) or Location (11 and older) in bozo’s app settings.'
    : 'Bluetooth permission not granted';
}

/** bozo's own app info page, where a blocked permission is re-enabled by hand. */
export const openBleSettings = (): Promise<void> => Linking.openSettings();

/** The system location switch, which scanning on API 30 and below is also gated on. */
export const openLocationSettings = (): Promise<void> =>
  Platform.OS === 'android'
    ? Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS')
    : Promise.resolve();

const toBytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const toB64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

export interface AdapterOptions {
  log?: SyncLog;
  /** Extra MTU headroom check; see `frameLimit`. */
  onFrameLimit?: (bytes: number) => void;
}

/* Scan/connect/subscribe/write over ble-plx.
 *
 * Deliberately stateful and single-session: one instance per sync attempt, thrown
 * away afterwards. A long-lived connection is the wrong shape here - the board
 * advertises for seconds after a wake and then deep-sleeps whatever we are doing,
 * so holding a link open buys nothing and hides staleness. */
export class BlePlxTransport implements BleTransport {
  private log: SyncLog;
  private device: Device | null = null;
  private subs: Subscription[] = [];
  /* Payload bytes we may put in one frame, from the NEGOTIATED MTU. The firmware
   * sizes its notifications the same way; both reassemblers concatenate payloads
   * and do not care how long each was, which is what makes a short frame safe and
   * a truncated one fatal. */
  private payloadMax = FRAME_PAYLOAD_MAX;
  /* Did WE open this GATT link, or join one somebody else already had? Only the
   * opener may cancel it. The manager above is process-wide and the headless
   * standing link (link.ts) shares this JS runtime with the UI, so with both
   * "keep listening" and "sync on open" enabled two transports address the same
   * device at once. cancelConnection() tears down the shared GATT regardless of
   * who else is on it, so without this a foreground sync finishing would kill the
   * standing link mid-session - which surfaced as the link reporting itself
   * Disconnected seconds after it connected, over and over. */
  private ownsConnection = false;

  constructor(opts: AdapterOptions = {}) {
    this.log = opts.log ?? (() => {});
  }

  /* First advertiser carrying our service UUID wins, unless a stronger one turns up
   * inside the window. Filtering by UUID rather than by name because the name is
   * cosmetic and a user could plausibly have two boards. */
  async scan(timeoutMs: number): Promise<FoundDevice | null> {
    const permission = await ensureBlePermission();
    if (permission !== 'granted') throw new Error(blePermissionMessage(permission));
    const bt = bleManager();
    const state = await bt.state();
    if (state !== 'PoweredOn') {
      throw new Error(`Bluetooth is ${state.toLowerCase()}`);
    }

    return await new Promise<FoundDevice | null>((resolve, reject) => {
      let best: FoundDevice | null = null;
      let settled = false;

      const finish = (value: FoundDevice | null, err?: Error) => {
        if (settled) return;
        settled = true;
        bt.stopDeviceScan();
        clearTimeout(timer);
        err ? reject(err) : resolve(value);
      };

      const timer = setTimeout(() => finish(best), timeoutMs);

      bt.startDeviceScan([SERVICE_UUID], { allowDuplicates: false }, (err, dev) => {
        if (err) {
          return finish(
            null,
            new Error(
              err.errorCode === BleErrorCode.LocationServicesDisabled
                ? 'Location is off. Android 11 and older need it on to scan for Bluetooth.'
                : err.message
            )
          );
        }
        if (!dev) return;
        const found: FoundDevice = { id: dev.id, name: dev.name ?? dev.localName, rssi: dev.rssi };
        if (best === null || (found.rssi ?? -999) > (best.rssi ?? -999)) best = found;
        /* A board that is already close enough is not worth waiting out the rest of
         * the window for: every second spent scanning is a second of the board's
         * advertise window spent, and it sleeps whether or not we finished. */
        if ((found.rssi ?? -999) > -60) finish(found);
      });
    });
  }

  /* `autoConnect` hands the reconnect to the Android Bluetooth stack instead of
   * doing it here: the stack keeps a standing request and completes it the moment
   * the board advertises again, which is what makes paging to an unheld day work
   * seconds after a button press rather than at the next poll. It has no timeout by
   * design - a board that is asleep is not a failure, it is just not up yet. */
  async connect(deviceId: string, opts: { autoConnect?: boolean } = {}): Promise<void> {
    const bt = bleManager();
    /* requestMTU up front. Without it Android negotiates 23 bytes, which would make
     * a day-window ~90 frames instead of two - and 90 round trips will not fit in an
     * advertise window. */
    /* Join an existing link rather than racing a second connect onto it. Android
     * rejects a duplicate connect to an already-connected device, and the failure
     * used to come back as a plain connect error that read like the board was
     * missing. */
    /* Android caches a peripheral's services across firmware updates. Without
     * this, a characteristic added after pairing reads "not found" until the
     * phone's Bluetooth is toggled - exactly how NoteUp failed first. */
    const existing = (await bt.connectedDevices([SERVICE_UUID])).find((d) => d.id === deviceId);
    const dev = existing
      ? existing
      : opts.autoConnect
        ? await bt.connectToDevice(deviceId, {
            autoConnect: true,
            requestMTU: 247,
            refreshGatt: 'OnConnected',
          })
        : await bt.connectToDevice(deviceId, {
            requestMTU: 247,
            timeout: 10000,
            refreshGatt: 'OnConnected',
          });
    this.ownsConnection = !existing;
    if (existing) this.log('joined the standing link');
    await dev.discoverAllServicesAndCharacteristics();
    this.device = dev;

    const mtu = dev.mtu ?? 23;
    // 3 bytes to the ATT header, 4 to ours.
    this.payloadMax = Math.max(1, Math.min(FRAME_PAYLOAD_MAX, mtu - 3 - FRAME_HEADER));
    this.log(`connected, mtu ${mtu} (payload ${this.payloadMax})`);
  }

  /** Frames must be built at this size, or the OS silently drops the tail. */
  frameLimit(): number {
    return this.payloadMax;
  }

  /* Fires when the board goes away - which for this device is the NORMAL case, not
   * an error: it deep-sleeps on its own schedule regardless of who is connected.
   * The standing link (link.ts) uses this to know when to re-arm. */
  onDisconnected(handler: () => void): () => void {
    const sub = this.device?.onDisconnected(() => handler());
    return () => sub?.remove();
  }

  async subscribe(handler: NotifyHandler): Promise<() => void> {
    const dev = this.requireDevice();
    for (const uuid of [CHAR_DIGEST, CHAR_REQUEST, CHAR_STATUS, CHAR_NOTE_UP]) {
      const sub = dev.monitorCharacteristicForService(SERVICE_UUID, uuid, (err, char) => {
        if (err) {
          // A disconnect while monitoring surfaces here. Not fatal on its own -
          // the sync's own writes will fail next and carry the real story.
          this.log(`notify ${short(uuid)} stopped: ${err.message}`);
          return;
        }
        if (char?.value) handler(uuid, toBytes(char.value));
      });
      this.subs.push(sub);
    }
    return () => {
      for (const s of this.subs) s.remove();
      this.subs = [];
    };
  }

  /* Write-with-RESPONSE, always. Write-without-response is faster and completely
   * wrong here: it gives no backpressure, so a burst would overrun the board's
   * single reassembly buffer and every transfer would reset. The response IS the
   * flow control. */
  async writeFrame(charUuid: string, frame: Uint8Array): Promise<void> {
    const dev = this.requireDevice();
    await dev.writeCharacteristicWithResponseForService(SERVICE_UUID, charUuid, toB64(frame));
  }

  async disconnect(): Promise<void> {
    for (const s of this.subs) s.remove();
    this.subs = [];
    const dev = this.device;
    const owned = this.ownsConnection;
    this.device = null;
    this.ownsConnection = false;
    if (!dev) return;
    // Joined somebody else's link: drop our subscriptions (done above) and leave
    // the GATT up for whoever opened it.
    if (!owned) return;
    try {
      await dev.cancelConnection();
    } catch {
      // Already gone - the board very likely just deep-slept underneath us. That is
      // the designed-for case, not an error.
    }
  }

  private requireDevice(): Device {
    if (!this.device) throw new Error('not connected');
    return this.device;
  }
}

const short = (uuid: string) => uuid.slice(0, 8);

/** A failed scan, split into what to say and where the user can fix it. */
export interface BleScanProblem {
  message: string;
  fix: 'settings' | 'location' | null;
}

/* Continuous scan for the Display screen, which wants to SHOW every board it can see
 * rather than pick one. Separate from BlePlxTransport.scan() on purpose: that one
 * exists to end a scan as fast as possible because it is spending the board's
 * advertise window, and this one exists to keep looking while a human decides.
 *
 * Returns a stop function. Always call it - an abandoned native scan keeps the
 * phone's radio up. */
export function scanForDevices(
  onFound: (d: FoundDevice) => void,
  onError?: (problem: BleScanProblem) => void
): () => void {
  const bt = bleManager();
  let stopped = false;

  // Permission check is async; the scan itself cannot start until it resolves, but
  // the caller gets its stop function back immediately regardless.
  void ensureBlePermission().then((permission) => {
    if (stopped) return;
    if (permission !== 'granted') {
      onError?.({
        message: blePermissionMessage(permission),
        fix: permission === 'blocked' ? 'settings' : null,
      });
      return;
    }
    bt.startDeviceScan([SERVICE_UUID], { allowDuplicates: true }, (err, dev) => {
      if (err) {
        onError?.({
          message: err.message,
          fix: err.errorCode === BleErrorCode.LocationServicesDisabled ? 'location' : null,
        });
        return;
      }
      if (!dev) return;
      onFound({ id: dev.id, name: dev.name ?? dev.localName, rssi: dev.rssi });
    });
  });

  return () => {
    stopped = true;
    bt.stopDeviceScan();
  };
}
