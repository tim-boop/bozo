/* Which engine is active, and the one instance per model. The puller gets a
 * proxy, not a concrete engine: a standing link can outlive a model switch in the
 * Notes tab, and the next note must use the new choice without reconnecting. */

import type { AsrEngine } from './interface.ts';
import { ASR_MODELS, modelById, type AsrModel } from './models.ts';
import { StubAsrEngine } from './stub.ts';
import { WhisperEngine } from './whisper.ts';

let activeId = 'stub';
const engines = new Map<string, AsrEngine>();

export function setActiveModelId(id: string): void {
  activeId = modelById(id) ? id : 'stub';
}

export function engineFor(id: string): AsrEngine {
  const model = modelById(id) ?? modelById('stub')!;
  let engine = engines.get(model.id);
  if (!engine) {
    engine = createEngine(model);
    engines.set(model.id, engine);
  }
  return engine;
}

export function availableModels(): AsrModel[] {
  return ASR_MODELS;
}

/** The engine the note path should use right now. */
export function activeAsrEngine(): AsrEngine {
  return proxy;
}

class ActiveAsrEngine implements AsrEngine {
  get id(): string {
    return activeId;
  }

  get label(): string {
    return modelById(activeId)?.label ?? 'Stub ASR';
  }

  isReady(): Promise<boolean> {
    return engineFor(activeId).isReady();
  }

  preload(): Promise<void> {
    return engineFor(activeId).preload();
  }

  transcribeWav(wavPath: string, durationMs: number): Promise<string> {
    return engineFor(activeId).transcribeWav(wavPath, durationMs);
  }

  release(): Promise<void> {
    return engineFor(activeId).release();
  }
}

const proxy = new ActiveAsrEngine();

function createEngine(model: AsrModel): AsrEngine {
  if (model.kind === 'whisper') return new WhisperEngine(model);
  return new StubAsrEngine();
}
