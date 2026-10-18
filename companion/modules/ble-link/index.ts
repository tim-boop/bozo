/* The foreground service that keeps the link to the display listenable.
 *
 * Android-only: iOS has its own background-BLE model (the `bluetooth-central`
 * UIBackgroundMode already declared in app.json) and no notion of a foreground
 * service, so every call here is a no-op there rather than a crash. */

import { NativeModule, requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

declare class BleLinkNative extends NativeModule {
  start(): void;
  stop(): void;
  setStatus(title: string, text: string): void;
  isRunning(): boolean;
  isBatteryOptimised(): boolean;
  requestBatteryExemption(): void;
}

const native = requireOptionalNativeModule<BleLinkNative>('BleLink');

/** Task name the service starts; must match AppRegistry.registerHeadlessTask. */
export const BLE_LINK_TASK = 'BleLink';

export function startLinkService(): void {
  if (Platform.OS !== 'android') return;
  /* A missing native module means the JS is running against a build that does not
   * contain it - the usual cause is Metro serving a newer bundle than the installed
   * APK. Silence here costs an hour: the toggle looks on, nothing happens, and
   * there is nothing in the log to say why. */
  if (!native) {
    console.warn('[link] native BleLink module missing - rebuild and reinstall the app');
    return;
  }
  native.start();
}

export function stopLinkService(): void {
  if (Platform.OS !== 'android') return;
  native?.stop();
}

/* What the ongoing notification says. Best-effort and deliberately quiet: the
 * notification is a readout, and failing to update it must never disturb the link
 * that is reporting. */
export function setLinkNotification(title: string, text: string): void {
  if (Platform.OS !== 'android') return;
  native?.setStatus(title, text);
}

export function linkServiceRunning(): boolean {
  if (Platform.OS !== 'android') return false;
  return native?.isRunning() ?? false;
}

/* Android's App Standby buckets, not Doze - a foreground service is already exempt
 * from Doze. A "restricted" app can still have this service stopped hours in, which
 * presents as a link that used to work. Reported rather than assumed, because only
 * the user can grant it and the answer changes behind the app's back. */
export function linkBatteryOptimised(): boolean {
  if (Platform.OS !== 'android') return false;
  return native?.isBatteryOptimised() ?? false;
}

export function requestLinkBatteryExemption(): void {
  if (Platform.OS !== 'android') return;
  native?.requestBatteryExemption();
}
