/* The bars a note card draws.
 *
 * The WAV is ours - 44-byte header, mono, 16-bit PCM at 16 kHz (decodeAdpcmToWav)
 * - so this reads the samples directly rather than asking a player for them. The
 * finished 0..1 bars are what gets stored: a card outlives the pull, and decoding
 * a file again on every repaint is not a thing to do in a list.
 */

import { WAV_HEADER_BYTES } from '../protocol/adpcm.ts';

export const WAVE_BARS = 40;

/* Each bar is its bucket's peak, normalised against the note's own 95th
 * percentile: a quiet recording still fills the strip, and one cough cannot flatten
 * everything else to nothing. Digital silence stays all zeroes, which the card
 * draws as a thin flat line rather than an empty gap. */
export function peaksFromWav(wav: Uint8Array, bars = WAVE_BARS): number[] {
  if (bars <= 0) return [];
  const sampleCount = Math.max(0, (wav.length - WAV_HEADER_BYTES) >> 1);
  if (sampleCount === 0) return new Array(bars).fill(0);

  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const peaks: number[] = new Array(bars).fill(0);

  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * sampleCount) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * sampleCount) / bars));
    let peak = 0;
    for (let s = from; s < Math.min(to, sampleCount); s++) {
      const value = Math.abs(view.getInt16(WAV_HEADER_BYTES + s * 2, true));
      if (value > peak) peak = value;
    }
    peaks[i] = peak;
  }

  const sorted = [...peaks].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))] ?? 0;
  /* p95 is zero when nearly the whole note is silent - a single click, or a note
   * shorter than the strip. Falling back to the loudest bar keeps that one event
   * visible instead of drawing nothing. */
  const reference = p95 > 0 ? p95 : (sorted[sorted.length - 1] ?? 0);
  if (reference <= 0) return peaks.map(() => 0);
  return peaks.map((p) => Math.min(1, p / reference));
}
