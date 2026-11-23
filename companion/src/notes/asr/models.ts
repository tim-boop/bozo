/* Model catalog, download and cache. Weights arrive on demand in document
 * storage, where whisper.cpp can mmap them; no model bytes ship in the APK.
 * Every download is size and SHA-256 checked against upstream before load. */

import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { File } from 'expo-file-system';

export type ModelKind = 'stub' | 'whisper';

export interface AsrModel {
  id: string;
  label: string;
  /** One line for the picker: language, approximate size, what it buys. */
  detail: string;
  kind: ModelKind;
  /** Exact download size; 0 for built-in engines. */
  sizeBytes: number;
  filename?: string;
  url?: string;
  sha256?: string;
}

const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';

export const ASR_MODELS: AsrModel[] = [
  {
    id: 'stub',
    label: 'Stub',
    detail: 'Instant test echo · 0 MB',
    kind: 'stub',
    sizeBytes: 0,
  },
  {
    id: 'whisper-tiny-en-q5',
    label: 'Whisper Tiny (Q5)',
    detail: 'English · 32 MB · fastest real model',
    kind: 'whisper',
    sizeBytes: 32_166_155,
    filename: 'ggml-tiny.en-q5_1.bin',
    url: `${HF}/ggml-tiny.en-q5_1.bin`,
    sha256: 'c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b',
  },
  {
    id: 'whisper-tiny-en',
    label: 'Whisper Tiny',
    detail: 'English · 78 MB · full precision',
    kind: 'whisper',
    sizeBytes: 77_704_715,
    filename: 'ggml-tiny.en.bin',
    url: `${HF}/ggml-tiny.en.bin`,
    sha256: '921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f',
  },
  {
    id: 'whisper-base-en-q5',
    label: 'Whisper Base (Q5)',
    detail: 'English · 60 MB · slower, more accurate',
    kind: 'whisper',
    sizeBytes: 59_721_011,
    filename: 'ggml-base.en-q5_1.bin',
    url: `${HF}/ggml-base.en-q5_1.bin`,
    sha256: '4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f',
  },
];

export function modelById(id: string): AsrModel | null {
  return ASR_MODELS.find((m) => m.id === id) ?? null;
}

export function isModelDownloaded(id: string): boolean {
  const model = modelById(id);
  if (!model) return false;
  if (model.kind === 'stub') return true;
  const file = new File(modelFilePath(model));
  return file.exists && file.size === model.sizeBytes;
}

/** Absolute file:// path the engine loads. Empty for built-in models. */
export function modelFilePath(model: AsrModel): string {
  if (model.kind === 'stub' || !model.filename) return '';
  return `${modelsDir()}${model.filename}`;
}

export function deleteModel(id: string): void {
  const model = modelById(id);
  if (!model || model.kind === 'stub') return;
  try {
    const file = new File(modelFilePath(model));
    if (file.exists) file.delete();
  } catch {
    // A stray model file is only disk; a later download overwrites it.
  }
}

export interface DownloadProgress {
  /** 0..100. */
  percent: number;
  writtenBytes: number;
  totalBytes: number;
}

/** Download and verify one model. Re-downloads over a partial file. */
export async function downloadModel(
  id: string,
  onProgress?: (p: DownloadProgress) => void,
): Promise<string> {
  const model = modelById(id);
  if (!model) throw new Error(`unknown model ${id}`);
  if (model.kind === 'stub') return '';
  if (!model.url || !model.filename || !model.sha256) {
    throw new Error(`${model.label} has no download source`);
  }
  if (isModelDownloaded(id)) return modelFilePath(model);

  const dir = modelsDir();
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });

  const destination = modelFilePath(model);
  const resumable = FileSystem.createDownloadResumable(
    model.url,
    destination,
    {},
    (p) => {
      const total = model.sizeBytes;
      const written = p.totalBytesWritten;
      onProgress?.({
        percent: total > 0 ? Math.min(100, (written / total) * 100) : 0,
        writtenBytes: written,
        totalBytes: total,
      });
    },
  );

  const result = await resumable.downloadAsync();
  if (!result?.uri) throw new Error('download did not finish');

  const file = new File(destination);
  if (!file.exists || file.size !== model.sizeBytes) {
    deleteModel(id);
    throw new Error(`expected ${model.sizeBytes} bytes, got ${file.exists ? file.size : 0}`);
  }

  const digest = await Crypto.digest(
    Crypto.CryptoDigestAlgorithm.SHA256,
    await file.bytes(),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (hex !== model.sha256) {
    deleteModel(id);
    throw new Error('SHA-256 mismatch; the download was corrupted');
  }

  return destination;
}

function modelsDir(): string {
  const root = FileSystem.documentDirectory;
  if (!root) throw new Error('document directory is unavailable');
  return `${root}files/models/`;
}

/** Status for the picker without touching the network. */
export function modelStatus(id: string): 'ready' | 'missing' {
  return isModelDownloaded(id) ? 'ready' : 'missing';
}
