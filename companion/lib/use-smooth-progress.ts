import * as React from 'react';
import {
  cancelAnimation,
  Easing,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

/* A playhead clock. The player reports coarse samples, so run one linear
 * animation over the remaining recording and resync only when it drifts. */
export function useSmoothProgress({
  progress,
  duration,
  playing,
}: {
  /** Actual 0..1 position from the player. */
  progress: number;
  /** Whole recording in seconds. */
  duration: number;
  playing: boolean;
}): SharedValue<number> {
  const smooth = useSharedValue(clamp(progress));
  const latest = React.useRef({ progress, duration });
  latest.current = { progress, duration };
  const clock = React.useRef<{ startedAt: number; from: number; duration: number } | null>(null);

  const start = React.useCallback(
    (from: number, total: number) => {
      const value = clamp(from);
      const remaining = Math.max(0.08, (1 - value) * total);
      clock.current = { startedAt: Date.now(), from: value, duration: total };
      smooth.value = value;
      smooth.value = withTiming(1, {
        duration: remaining * 1000,
        easing: Easing.linear,
      });
    },
    [smooth]
  );

  /* Play, pause, resume. Deliberately not keyed on `progress`: a new sample
   * should not restart the clock. */
  React.useEffect(() => {
    const { progress: p, duration: d } = latest.current;
    if (playing) {
      start(p, d);
      return;
    }
    clock.current = null;
    cancelAnimation(smooth);
    smooth.value = withTiming(clamp(p), {
      duration: 140,
      easing: Easing.linear,
    });
  }, [playing, smooth, start]);

  /* More than max(250ms, 3%) off the real position restarts the remaining run
   * from it; the margin lets normal sample jitter through. */
  React.useEffect(() => {
    if (!playing) return;
    const c = clock.current;
    if (!c || c.duration <= 0) return;
    const p = clamp(progress);
    const expected = clamp(c.from + (Date.now() - c.startedAt) / 1000 / c.duration);
    if (Math.abs(expected - p) > Math.max(0.25, c.duration * 0.03)) {
      start(p, latest.current.duration);
    }
  }, [playing, progress, smooth, start]);

  return smooth;
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}
