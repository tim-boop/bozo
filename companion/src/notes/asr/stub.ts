import type { AsrEngine } from './interface.ts';

/* Instant, deterministic, and says nothing about the recording. That is the point:
 * it proves the transfer and the reply path while leaving the audio untested. */
export class StubAsrEngine implements AsrEngine {
  readonly id = 'stub';
  readonly label = 'Stub ASR';

  async isReady(): Promise<boolean> {
    return true;
  }

  async preload(): Promise<void> {
    // Nothing native to load.
  }

  async transcribeWav(_wavPath: string, durationMs: number): Promise<string> {
    return `Captured voice note (${(durationMs / 1000).toFixed(1)}s) — ASR stub ok`;
  }

  async release(): Promise<void> {
    // Nothing native to release.
  }
}
