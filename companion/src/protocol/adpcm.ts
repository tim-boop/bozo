/* IMA ADPCM .adp -> 16 kHz mono PCM, pure TypeScript.
 *
 * Mirrors the encoder in firmware src/data/note_store.cpp: 36-byte header, then
 * 4-bit nibbles with the LOW nibble first. The header carries the compressed
 * sample count and a CRC-32/IEEE over the payload, so a truncated or mangled BLE
 * transfer is rejected here rather than played back as noise.
 *
 * No RN/Expo imports: this runs under bare `node --test`. */

export const ADP_HEADER_BYTES = 36;
export const ADP_MAGIC = 0x4f5a4f42; // "BOZO" little-endian
export const ADP_VERSION = 1;
export const ADP_CODEC_IMA = 1;
export const ADP_SAMPLE_RATE = 16_000;
export const ADP_MAX_SAMPLES = 160_000;
export const ADP_MAX_PAYLOAD = 80_000;
export const ADP_MAX_DURATION_MS = 10_000;
export const WAV_HEADER_BYTES = 44;

/* The exact tables from note_store.cpp. Keeping them identical is the whole
 * point: the encoder's predictor update assumes this decoder's step sizes. */
const INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8] as const;
const STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
  50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230,
  253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963,
  1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327,
  3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442,
  11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794,
  32767,
] as const;

export interface AdpHeader {
  sampleCount: number;
  payloadLen: number;
  durationMs: number;
  deviceEpoch: number;
  payloadCrc: number;
  initialPredictor: number;
  initialStepIndex: number;
}

export interface DecodedAdp {
  header: AdpHeader;
  samples: Int16Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32/IEEE (reflected 0xEDB88320), the same value the firmware stores. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function viewOf(buf: Uint8Array): DataView {
  return new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
}

/* Parse and validate the header, returning it with no payload copy. Throws on
 * anything that cannot be a note the firmware wrote. */
export function parseAdp(data: Uint8Array): AdpHeader {
  if (data.length < ADP_HEADER_BYTES) throw new Error('adp too short');
  const view = viewOf(data);

  if (view.getUint32(0, true) !== ADP_MAGIC) throw new Error('bad adp magic');
  if (data[4] !== ADP_VERSION) throw new Error(`unknown adp version ${data[4]}`);
  if (data[5] !== ADP_CODEC_IMA) throw new Error(`unsupported adp codec ${data[5]}`);
  if (data[6] !== 1) throw new Error(`unsupported adp channels ${data[6]}`);
  if (view.getUint16(8, true) !== ADP_SAMPLE_RATE) {
    throw new Error(`unsupported adp sample rate ${view.getUint16(8, true)}`);
  }

  const sampleCount = view.getUint32(12, true);
  const payloadLen = view.getUint32(16, true);
  const durationMs = view.getUint32(20, true);
  const initialStepIndex = data[34];

  if (sampleCount === 0 || sampleCount > ADP_MAX_SAMPLES) {
    throw new Error(`adp sample count ${sampleCount} out of range`);
  }
  if (payloadLen > ADP_MAX_PAYLOAD) {
    throw new Error(`adp payload ${payloadLen} exceeds ${ADP_MAX_PAYLOAD}`);
  }
  // The encoder emits two samples per byte and pads a lone final nibble, so a
  // mismatch means the count and the bytes do not describe the same note.
  if (payloadLen !== Math.ceil(sampleCount / 2)) {
    throw new Error(`adp payload ${payloadLen} does not match ${sampleCount} samples`);
  }
  if (durationMs > ADP_MAX_DURATION_MS) {
    throw new Error(`adp duration ${durationMs} exceeds ${ADP_MAX_DURATION_MS}`);
  }
  if (data.length !== ADP_HEADER_BYTES + payloadLen) {
    throw new Error('adp length does not match payload length');
  }
  if (initialStepIndex > 88) {
    throw new Error(`adp step index ${initialStepIndex} out of range`);
  }

  const payloadCrc = view.getUint32(28, true);
  if (crc32(data.subarray(ADP_HEADER_BYTES)) !== payloadCrc) {
    throw new Error('adp payload crc mismatch');
  }

  return {
    sampleCount,
    payloadLen,
    durationMs,
    deviceEpoch: view.getUint32(24, true),
    payloadCrc,
    initialPredictor: view.getInt16(32, true),
    initialStepIndex,
  };
}

export function decodeAdpcm(data: Uint8Array): DecodedAdp {
  const header = parseAdp(data);
  const payload = data.subarray(ADP_HEADER_BYTES);
  const samples = new Int16Array(header.sampleCount);

  let predictor = header.initialPredictor;
  let stepIndex = header.initialStepIndex;

  for (let i = 0; i < header.sampleCount; i++) {
    const byte = payload[i >> 1]!;
    const nibble = i & 1 ? byte >> 4 : byte & 0x0f;
    const step = STEP_TABLE[stepIndex]!;

    let diff = step >> 3;
    if (nibble & 4) diff += step;
    if (nibble & 2) diff += step >> 1;
    if (nibble & 1) diff += step >> 2;
    predictor += nibble & 8 ? -diff : diff;
    if (predictor > 32767) predictor = 32767;
    if (predictor < -32768) predictor = -32768;
    samples[i] = predictor;

    stepIndex += INDEX_TABLE[nibble & 7]!;
    if (stepIndex < 0) stepIndex = 0;
    if (stepIndex > 88) stepIndex = 88;
  }

  return { header, samples };
}

export function decodeAdpcmToPcm(data: Uint8Array): Int16Array {
  return decodeAdpcm(data).samples;
}

/* Complete standalone WAV, ready to write to disk or hand to an audio player.
 * 16-bit PCM mono at 16 kHz: the format the note was captured in. */
export function decodeAdpcmToWav(data: Uint8Array): Uint8Array {
  const { samples } = decodeAdpcm(data);
  const dataBytes = samples.length * 2;
  const wav = new Uint8Array(WAV_HEADER_BYTES + dataBytes);
  const view = viewOf(wav);

  writeAscii(wav, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(wav, 8, 'WAVE');
  writeAscii(wav, 12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, ADP_SAMPLE_RATE, true);
  view.setUint32(28, ADP_SAMPLE_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(wav, 36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < samples.length; i++) {
    view.setInt16(WAV_HEADER_BYTES + i * 2, samples[i]!, true);
  }
  return wav;
}

function writeAscii(buf: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) buf[offset + i] = text.charCodeAt(i);
}
