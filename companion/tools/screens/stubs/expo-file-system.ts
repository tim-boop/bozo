/* Screenshot-only expo-file-system: enough of the new API for note metadata and
 * the model-ready row, with no disk access. Model files report the size the
 * catalogue expects, so the Settings screenshot shows a configured phone. */

const MODEL_SIZES: Record<string, number> = {
  'ggml-tiny.en-q5_1.bin': 32_166_155,
  'ggml-tiny.en.bin': 77_704_715,
  'ggml-base.en-q5_1.bin': 59_721_011,
};

function joinParts(parts: unknown[]): string {
  return parts
    .map((part) => String(part))
    .join('/')
    .replace(/\/+/g, '/')
    .replace('file:/', 'file:///');
}

const written = new Map<string, Uint8Array>();

export class File {
  uri: string;

  constructor(...parts: unknown[]) {
    this.uri = joinParts(parts);
  }

  get exists(): boolean {
    return true;
  }

  get size(): number {
    const name = this.uri.split('/').pop() ?? '';
    return MODEL_SIZES[name] ?? written.get(this.uri)?.byteLength ?? 0;
  }

  bytes(): Uint8Array {
    return written.get(this.uri) ?? new Uint8Array(0);
  }

  write(bytes: Uint8Array): void {
    written.set(this.uri, bytes);
  }

  delete(): void {
    written.delete(this.uri);
  }
}

export class Directory {
  uri: string;

  constructor(...parts: unknown[]) {
    this.uri = joinParts(parts);
  }

  get exists(): boolean {
    return true;
  }

  create(_options?: unknown): void {}
}

export const Paths = {
  document: 'file:///documents',
};
