/* Screenshot-only foreground link: report a healthy service so the Display
 * screen shows a configured phone instead of a web no-op. */

export const BLE_LINK_TASK = 'BleLink';

export function startLinkService(): void {}
export function stopLinkService(): void {}
export function setLinkNotification(_title: string, _text: string): void {}
export function linkServiceRunning(): boolean {
  return true;
}
export function linkBatteryOptimised(): boolean {
  return false;
}
export function requestLinkBatteryExemption(): void {}
