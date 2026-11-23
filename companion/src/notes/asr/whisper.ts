/* whisper.rn adapter. whisper.cpp is loaded lazily, so choosing the stub never
 * pays for JSI installation or a native context. */

import type { WhisperContext } from 'whisper.rn/index';

import type { AsrEngine } from './interface.ts';
import { isModelDownloaded, modelFilePath, type AsrModel } from './models.ts';

/* The link can sit connected for hours with no note. Holding 150-300 MB of model
 * in a background service is how Android's LMK gets invited to kill the app. */
const IDLE_MS = 2 * 60_000;

export class WhisperEngine implements AsrEngine {
  readonly id: string;
  readonly label: string;

  private model: AsrModel;
  private context: WhisperContext | null = null;
  private loading: Promise<WhisperContext> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  /* whisper.cpp rejects a second transcription on the same context. Notes can
   * arrive faster than inference, so calls queue instead of failing. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(model: AsrModel) {
    this.model = model;
    this.id = model.id;
    this.label = model.label;
  }

  async isReady(): Promise<boolean> {
    return isModelDownloaded(this.id);
  }

  async preload(): Promise<void> {
    await this.ensureContext();
  }

  transcribeWav(wavPath: string, durationMs: number): Promise<string> {
    const run = this.chain.then(() => this.runTranscribe(wavPath, durationMs));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async runTranscribe(wavPath: string, durationMs: number): Promise<string> {
    const context = await this.ensureContext();
    this.clearIdle();
    try {
      const task = context.transcribe(wavPath, {
        language: 'en',
        maxThreads: 4,
        duration: durationMs,
      });
      const result = await task.promise;
      return result.result.trim();
    } finally {
      this.armIdle();
    }
  }

  async release(): Promise<void> {
    this.clearIdle();
    const context = this.context;
    this.context = null;
    this.loading = null;
    if (!context) return;
    try {
      await context.release();
    } catch {
      // Already gone; the memory is native's problem now, not the note path's.
    }
  }

  private async ensureContext(): Promise<WhisperContext> {
    if (!isModelDownloaded(this.id)) throw new Error(`${this.label} is not downloaded`);
    const context = await this.load();
    this.armIdle();
    return context;
  }

  private load(): Promise<WhisperContext> {
    if (this.context) return Promise.resolve(this.context);
    if (this.loading) return this.loading;

    this.loading = (async () => {
      const { initWhisper } = await import('whisper.rn/index');
      const context = await initWhisper({ filePath: modelFilePath(this.model) });
      this.context = context;
      return context;
    })().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private armIdle(): void {
    this.clearIdle();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      void this.release();
    }, IDLE_MS);
  }

  private clearIdle(): void {
    if (this.idleTimer === null) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
