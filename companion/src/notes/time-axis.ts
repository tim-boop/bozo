/* The ticks under a note's waveform. Kept pure so the axis stays a calculation,
 * not a pile of edge-case branches in the component. */

/* Nice clock steps: a ruler should land on seconds a person would say out loud. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

/** Tick positions in seconds, from 0 to the exact clip end, at most `maxTicks`. */
export function timeTicks(duration: number, maxTicks = 5): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [0];
  const target = duration / Math.max(1, maxTicks - 1);
  const step = STEPS.find((s) => s >= target) ?? Math.ceil(target / 3600) * 3600;

  const ticks = [0];
  for (let t = step; t < duration - 0.5; t += step) ticks.push(t);
  if (duration > 0.5) ticks.push(duration);
  return ticks;
}

/** A clip time as m:ss. Voice notes never run long enough to need hours. */
export function clockLabel(total: number): string {
  const seconds = Math.max(0, Math.floor(total));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
