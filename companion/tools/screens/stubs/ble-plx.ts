/* Screenshot-only stand-in for react-native-ble-plx. No scan is ever started. */

export const BleErrorCode = {
  LocationServicesDisabled: 601,
} as const;

export type Device = unknown;
export type Subscription = { remove(): void };

/* A board in advertise range, so the Display screen has a found device. */
const FIXTURE_DEVICE = {
  id: '02:00:00:00:00:01',
  name: 'bozo',
  localName: 'bozo',
  rssi: -52,
};

let scanTimer: ReturnType<typeof setTimeout> | null = null;

export class BleManager {
  async state(): Promise<string> {
    return 'PoweredOff';
  }

  async connectedDevices(): Promise<Device[]> {
    return [];
  }

  startDeviceScan(
    _serviceUUIDs: string[] | null,
    _options: unknown,
    listener: (error: unknown, device: unknown) => void
  ): void {
    this.stopDeviceScan();
    scanTimer = setTimeout(() => listener(null, FIXTURE_DEVICE), 250);
  }

  stopDeviceScan(): void {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = null;
  }

  async connectToDevice(): Promise<never> {
    throw new Error('Bluetooth is unavailable in screenshot mode');
  }
}
