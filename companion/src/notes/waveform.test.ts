import assert from 'node:assert/strict';
import test from 'node:test';

import { WAV_HEADER_BYTES } from '../protocol/adpcm.ts';
import { WAVE_BARS, peaksFromWav } from './waveform.ts';

/** A WAV-shaped buffer: the header bytes are irrelevant, only the sample offset is. */
function wav(samples: number[]): Uint8Array {
  const bytes = new Uint8Array(WAV_HEADER_BYTES + samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(WAV_HEADER_BYTES + i * 2, samples[i]!, true);
  }
  return bytes;
}

test('silence draws a flat line, not a missing one', () => {
  const peaks = peaksFromWav(wav(new Array(1600).fill(0)));
  assert.equal(peaks.length, WAVE_BARS);
  assert.ok(peaks.every((p) => p === 0));
});

test('an empty or header-only file still yields a full set of bars', () => {
  assert.equal(peaksFromWav(new Uint8Array(0)).length, WAVE_BARS);
  assert.equal(peaksFromWav(new Uint8Array(WAV_HEADER_BYTES)).length, WAVE_BARS);
});

test('a note shorter than the bar count does not crash or lose bars', () => {
  const peaks = peaksFromWav(wav([1000, -1000, 500]));
  assert.equal(peaks.length, WAVE_BARS);
  assert.ok(peaks.some((p) => p > 0));
  assert.ok(peaks.every((p) => p >= 0 && p <= 1));
});

test('every bar is a peak of its own bucket, right side included', () => {
  // 40 buckets of 4 samples: only the last bucket is loud.
  const samples = new Array(160).fill(0);
  samples[159] = 30000;
  const peaks = peaksFromWav(wav(samples));
  assert.equal(peaks[WAVE_BARS - 1], 1);
  assert.ok(peaks.slice(0, -1).every((p) => p === 0));
});

/* The point of the 95th percentile: one loud sample must not shrink the rest of the
 * note into a flat line, which scaling to the absolute maximum would do. */
test('one loud spike does not flatten the rest of the note', () => {
  const samples = new Array(1600).fill(0);
  for (let i = 0; i < samples.length; i++) samples[i] = 4000;
  samples[0] = 32000;

  const peaks = peaksFromWav(wav(samples));
  const quietBar = peaks[peaks.length - 1]!;
  assert.equal(peaks[0], 1);
  assert.ok(quietBar > 0.5, `ordinary audio should stay readable, got ${quietBar}`);
});

test('a quiet recording is normalised to fill the strip', () => {
  const samples = new Array(1600).fill(0);
  for (let i = 0; i < samples.length; i++) samples[i] = i % 400 === 0 ? 600 : 0;

  const peaks = peaksFromWav(wav(samples));
  assert.equal(Math.max(...peaks), 1);
});

test('the bar count is respected when asked for another', () => {
  assert.equal(peaksFromWav(wav(new Array(160).fill(100)), 8).length, 8);
  assert.deepEqual(peaksFromWav(wav([1]), 0), []);
});
