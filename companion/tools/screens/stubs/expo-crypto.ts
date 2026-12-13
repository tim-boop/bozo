/* Screenshot-only expo-crypto: model downloads are the only caller and never run. */

export const CryptoDigestAlgorithm = {
  SHA256: 'SHA-256',
} as const;

export async function digest(_algorithm: string, _data: Uint8Array): Promise<ArrayBuffer> {
  return new ArrayBuffer(0);
}

export async function digestStringAsync(_algorithm: string, _data: string): Promise<string> {
  return '';
}
