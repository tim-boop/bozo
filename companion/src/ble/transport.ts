/* The one seam between "how bytes reach the board" and the sync logic above it.
 *
 * Same reasoning as the firmware's platform/ layer: react-native-ble-plx is a
 * vendor detail, so it is named in exactly one file (adapter.ts, added once the
 * dependency is installed) and nothing else in src/ imports it. That keeps
 * sync.ts runnable under `node --test` with a fake transport, which is the only
 * way to test a Bluetooth flow without a phone and a charged board in the room. */

import type { Opcode } from '../protocol/constants.ts';
import type { PlanReason } from '../protocol/plan.ts';
import type { DeviceStatus } from '../protocol/types.ts';

export interface FoundDevice {
  id: string;
  name: string | null;
  /** dBm; used to prefer the nearer board when two are on the desk. */
  rssi: number | null;
}

export type NotifyHandler = (charUuid: string, value: Uint8Array) => void;

export interface BleTransport {
  /** Resolve the first advertising calendar, or null if none appears in time. */
  scan(timeoutMs: number): Promise<FoundDevice | null>;

  connect(deviceId: string): Promise<void>;

  /** Subscribe to every notifying characteristic; returns an unsubscribe fn. */
  subscribe(handler: NotifyHandler): Promise<() => void>;

  /** Write one already-framed packet. Frames must arrive in order. */
  writeFrame(charUuid: string, frame: Uint8Array): Promise<void>;

  /* Payload bytes the link can carry in one frame, known only after connect (it
   * comes from the negotiated MTU). Omitted by transports that do not care - the
   * fake board in the tests writes whatever it is handed. */
  frameLimit?(): number;

  disconnect(): Promise<void>;
}

/** What the app wants to show after a sync attempt. */
export interface SyncResult {
  outcome: 'synced' | 'up-to-date' | 'no-device' | 'failed';
  daysSent: number;
  daysSkipped: number;
  /** Extra days the device asked for mid-session, if any. */
  daysRequested: number;
  /** Per-slot detail, in slot order - what the Slots screen reports. */
  slots: { slot: number; sent: number; skipped: number; reason: PlanReason }[];
  /* The board's own account of itself: battery, firmware, which calendar is on
   * the panel. Null when it never notified one, which is not a failure - STATUS
   * is the board volunteering information, not something we ask for. */
  status: DeviceStatus | null;
  deviceId?: string;
  deviceName?: string | null;
  error?: string;
}

export interface SyncLog {
  (message: string): void;
}

export type { Opcode };
