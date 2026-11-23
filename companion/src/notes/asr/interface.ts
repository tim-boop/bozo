/* The seam a real on-device model plugs into. `preload` is called as soon as a
 * manifest arrives so model loading overlaps the BLE transfer, and `release`
 * lets an engine drop its native context when it has been idle. */

export interface AsrEngine {
  readonly id: string;
  readonly label: string;
  isReady(): Promise<boolean>;
  preload(): Promise<void>;
  transcribeWav(wavPath: string, durationMs: number): Promise<string>;
  release(): Promise<void>;
}
