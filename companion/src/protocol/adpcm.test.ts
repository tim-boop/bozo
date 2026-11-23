/* Runs with zero dependencies: `node --test src/protocol/`
 * (Node >= 23 strips the TS types natively.) */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ADP_HEADER_BYTES,
  ADP_MAGIC,
  ADP_SAMPLE_RATE,
  WAV_HEADER_BYTES,
  crc32,
  decodeAdpcm,
  decodeAdpcmToPcm,
  decodeAdpcmToWav,
  parseAdp,
} from './adpcm.ts';

/* The exact tables and predictor update from src/data/note_store.cpp. The test
 * is the only encoder available, and it must stay byte-compatible with firmware. */
const INDEX_TABLE = [-1, -1, -1, -1, 2, 4, 6, 8];
const STEP_TABLE = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45,
  50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230,
  253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963,
  1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327,
  3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442,
  11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794,
  32767,
];

function encodeSamples(samples: Int16Array): Uint8Array {
  const out: number[] = [];
  let predictor = 0;
  let stepIndex = 0;
  let pending = -1;

  for (const sample of samples) {
    const step = STEP_TABLE[stepIndex]!;
    let diff = sample - predictor;
    let nibble = 0;
    if (diff < 0) {
      nibble = 8;
      diff = -diff;
    }
    if (diff >= step) {
      nibble |= 4;
      diff -= step;
    }
    if (diff >= step >> 1) {
      nibble |= 2;
      diff -= step >> 1;
    }
    if (diff >= step >> 2) nibble |= 1;

    let delta = step >> 3;
    if (nibble & 4) delta += step;
    if (nibble & 2) delta += step >> 1;
    if (nibble & 1) delta += step >> 2;
    predictor = nibble & 8 ? predictor - delta : predictor + delta;
    if (predictor > 32767) predictor = 32767;
    if (predictor < -32768) predictor = -32768;

    stepIndex += INDEX_TABLE[nibble & 7]!;
    if (stepIndex < 0) stepIndex = 0;
    if (stepIndex > 88) stepIndex = 88;

    if (pending < 0) pending = nibble;
    else {
      out.push((pending & 0x0f) | (nibble << 4));
      pending = -1;
    }
  }
  if (pending >= 0) out.push(pending & 0x0f);

  return Uint8Array.from(out);
}

interface AdpOverrides {
  magic?: number;
  version?: number;
  codec?: number;
  channels?: number;
  sampleRate?: number;
  sampleCount?: number;
  payloadLen?: number;
  durationMs?: number;
  payloadCrc?: number;
  stepIndex?: number;
  predictor?: number;
}

function buildAdp(
  payload: Uint8Array,
  sampleCount: number,
  overrides: AdpOverrides = {},
): Uint8Array {
  const v = {
    magic: ADP_MAGIC,
    version: 1,
    codec: 1,
    channels: 1,
    sampleRate: ADP_SAMPLE_RATE,
    sampleCount,
    payloadLen: payload.length,
    durationMs: Math.floor((sampleCount * 1000) / ADP_SAMPLE_RATE),
    payloadCrc: crc32(payload),
    stepIndex: 0,
    predictor: 0,
    ...overrides,
  };

  const buf = new Uint8Array(ADP_HEADER_BYTES + payload.length);
  const view = new DataView(buf.buffer);
  view.setUint32(0, v.magic, true);
  buf[4] = v.version;
  buf[5] = v.codec;
  buf[6] = v.channels;
  buf[7] = 0;
  view.setUint16(8, v.sampleRate, true);
  view.setUint16(10, 0, true);
  view.setUint32(12, v.sampleCount, true);
  view.setUint32(16, v.payloadLen, true);
  view.setUint32(20, v.durationMs, true);
  view.setUint32(24, 1_700_000_000, true);
  view.setUint32(28, v.payloadCrc, true);
  view.setInt16(32, v.predictor, true);
  buf[34] = v.stepIndex;
  buf[35] = 0;
  buf.set(payload, ADP_HEADER_BYTES);
  return buf;
}

function referenceSamples(
  payload: Uint8Array,
  sampleCount: number,
  predictor = 0,
  stepIndex = 0,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const byte = payload[i >> 1]!;
    const nibble = i & 1 ? byte >> 4 : byte & 0x0f;
    const step = STEP_TABLE[stepIndex]!;
    let diff = step >> 3;
    if (nibble & 4) diff += step;
    if (nibble & 2) diff += step >> 1;
    if (nibble & 1) diff += step >> 2;
    predictor = nibble & 8 ? predictor - diff : predictor + diff;
    if (predictor > 32767) predictor = 32767;
    if (predictor < -32768) predictor = -32768;
    out.push(predictor);
    stepIndex += INDEX_TABLE[nibble & 7]!;
    if (stepIndex < 0) stepIndex = 0;
    if (stepIndex > 88) stepIndex = 88;
  }
  return out;
}

test('low nibble is the first sample', () => {
  // 0x07: low nibble feeds sample 0, high nibble sample 1. At step 7 the
  // magnitude-7 nibble raises the predictor by 7 + 3 + 1 = 11.
  const payload = Uint8Array.from([0x07]);
  const samples = decodeAdpcmToPcm(buildAdp(payload, 2));
  assert.equal(samples[0], 11);
  assert.deepEqual([...samples], referenceSamples(payload, 2));
});

test('header predictor and step index seed the decoder', () => {
  const adp = buildAdp(Uint8Array.from([0x00]), 1, { predictor: 1000, stepIndex: 30 });
  assert.equal(decodeAdpcmToPcm(adp)[0], 1000 + (STEP_TABLE[30]! >> 3));
});

test('sine wave reconstructs close to the source after settling', () => {
  const samples = new Int16Array(800);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.round(8000 * Math.sin((2 * Math.PI * 200 * i) / ADP_SAMPLE_RATE));
  }
  const payload = encodeSamples(samples);
  const decoded = decodeAdpcm(buildAdp(payload, samples.length)).samples;

  assert.equal(decoded.length, samples.length);

  let maxError = 0;
  let totalError = 0;
  for (let i = 200; i < samples.length; i++) {
    const error = Math.abs(decoded[i]! - samples[i]!);
    maxError = Math.max(maxError, error);
    totalError += error;
  }
  assert.ok(maxError < 1200, `max error ${maxError}`);
  assert.ok(totalError / (samples.length - 200) < 300, `mean error ${totalError}`);
});

test('a slow ramp tracks with bounded quantisation error', () => {
  const samples = new Int16Array(400);
  for (let i = 0; i < samples.length; i++) samples[i] = i * 50;
  const payload = encodeSamples(samples);
  const decoded = decodeAdpcmToPcm(buildAdp(payload, samples.length));

  let totalError = 0;
  for (let i = 64; i < samples.length; i++) {
    totalError += Math.abs(decoded[i]! - samples[i]!);
  }
  assert.ok(totalError / (samples.length - 64) < 50, `mean error ${totalError}`);
});

test('an odd sample count ignores the padding nibble', () => {
  const samples = Int16Array.from([0, 1000, 2000, 3000, 4000]);
  const payload = encodeSamples(samples);
  assert.equal(payload.length, 3); // five samples -> three bytes, high nibble padded

  const decoded = decodeAdpcmToPcm(buildAdp(payload, samples.length));
  assert.equal(decoded.length, 5);
  assert.deepEqual([...decoded], referenceSamples(payload, 5));
});

test('WAV output is a complete 16-bit mono 16 kHz RIFF file', () => {
  const samples = Int16Array.from([0, 1000, -1000, 32767, -32768]);
  const payload = encodeSamples(samples);
  const adp = buildAdp(payload, samples.length);
  const pcm = decodeAdpcmToPcm(adp);
  const wav = decodeAdpcmToWav(adp);
  const view = new DataView(wav.buffer);
  const text = (offset: number) => new TextDecoder().decode(wav.subarray(offset, offset + 4));

  assert.equal(wav.length, WAV_HEADER_BYTES + pcm.length * 2);
  assert.equal(text(0), 'RIFF');
  assert.equal(view.getUint32(4, true), wav.length - 8);
  assert.equal(text(8), 'WAVE');
  assert.equal(text(12), 'fmt ');
  assert.equal(view.getUint32(16, true), 16);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 16_000);
  assert.equal(view.getUint32(28, true), 32_000);
  assert.equal(view.getUint16(32, true), 2);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(text(36), 'data');
  assert.equal(view.getUint32(40, true), pcm.length * 2);

  for (let i = 0; i < pcm.length; i++) {
    assert.equal(view.getInt16(WAV_HEADER_BYTES + i * 2, true), pcm[i]);
  }
});

test('parseAdp accepts a valid file and reports its header', () => {
  const samples = Int16Array.from([0, 500, 1000]);
  const payload = encodeSamples(samples);
  const adp = buildAdp(payload, samples.length);
  const header = parseAdp(adp);

  assert.equal(header.sampleCount, 3);
  assert.equal(header.payloadLen, payload.length);
  assert.equal(header.durationMs, 0);
  assert.equal(header.payloadCrc, crc32(payload));
});

test('a corrupted payload fails the CRC', () => {
  const samples = Int16Array.from([0, 500, 1000, 1500]);
  const payload = encodeSamples(samples);
  const adp = buildAdp(payload, samples.length);
  adp[adp.length - 1]! ^= 0xff;
  assert.throws(() => parseAdp(adp), /crc mismatch/);
});

test('the CRC is standard IEEE, not the firmware CRC-16', () => {
  assert.equal(crc32(new Uint8Array(0)), 0);
  assert.equal(crc32(Uint8Array.from([0x31, 0x32, 0x33])), 0x884863d2);
});

test('parseAdp rejects every malformed header field', () => {
  const payload = encodeSamples(Int16Array.from([0, 500, 1000]));
  const good = buildAdp(payload, 3);
  const copy = () => good.slice();
  const u32 = (buf: Uint8Array, offset: number, value: number) =>
    new DataView(buf.buffer).setUint32(offset, value, true);

  assert.throws(() => parseAdp(good.subarray(0, 35)), /too short/);

  let buf = copy();
  u32(buf, 0, 0x12345678);
  assert.throws(() => parseAdp(buf), /magic/);

  buf = copy();
  buf[4] = 2;
  assert.throws(() => parseAdp(buf), /version/);

  buf = copy();
  buf[5] = 2;
  assert.throws(() => parseAdp(buf), /codec/);

  buf = copy();
  buf[6] = 2;
  assert.throws(() => parseAdp(buf), /channels/);

  buf = copy();
  new DataView(buf.buffer).setUint16(8, 8000, true);
  assert.throws(() => parseAdp(buf), /sample rate/);

  buf = copy();
  u32(buf, 12, 0);
  assert.throws(() => parseAdp(buf), /sample count 0/);

  buf = copy();
  u32(buf, 12, 160_001);
  assert.throws(() => parseAdp(buf), /sample count/);

  buf = copy();
  u32(buf, 16, 80_001);
  assert.throws(() => parseAdp(buf), /payload/);

  buf = copy();
  u32(buf, 12, 5); // five samples need three bytes, not the two in the file
  assert.throws(() => parseAdp(buf), /does not match/);

  buf = copy();
  u32(buf, 20, 10_001);
  assert.throws(() => parseAdp(buf), /duration/);

  buf = copy();
  buf[34] = 89;
  assert.throws(() => parseAdp(buf), /step index/);

  const trailing = new Uint8Array(good.length + 1);
  trailing.set(good);
  assert.throws(() => parseAdp(trailing), /length does not match/);

  assert.throws(() => parseAdp(good.subarray(0, good.length - 1)), /length does not match/);
});
