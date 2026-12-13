import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { useSmoothProgress } from '~/lib/use-smooth-progress';
import { cn } from '~/lib/utils';
import { clockLabel, timeTicks } from '~/src/notes/time-axis';
import { WAVE_BARS } from '~/src/notes/waveform';
import { cssInterop } from 'nativewind';
import { Play } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

/* react-native-svg paint props are real props, not styles. Route the Tailwind
 * fill/stroke classes there, the same way the wordmark does. */
const paint = {
  className: {
    target: false as const,
    nativeStyleToProp: { fill: 'fill' as const, stroke: 'stroke' as const },
  },
};
const PaintedPath = cssInterop(Path, paint);

const DOT = 6;
const AXIS_GAP = 6;
const AXIS_H = 25;
const LABEL_W = 42;
const MIN_LABEL_GAP = 44;

/* The drawn waveform for the note sheet, with a time ruler under it. The played
 * portion is a second SVG clipped by an animated wrapper; the playhead is a plain
 * animated View. */
export function NoteSparkline({
  peaks,
  progress,
  duration,
  playing,
  height = 96,
  onPress,
}: {
  peaks: number[];
  /** Actual 0..1 through the recording. */
  progress: number;
  /** Whole recording in seconds. */
  duration: number;
  playing: boolean;
  height?: number;
  onPress?: () => void;
}) {
  const [width, setWidth] = React.useState(0);
  const bars = peaks.length > 0 ? peaks : new Array(WAVE_BARS).fill(0);
  const pad = 4;

  const points = React.useMemo(() => {
    const n = Math.max(1, bars.length);
    return bars.map((peak, i) => ({
      x: n === 1 ? 0 : (i * 320) / (n - 1),
      y: height - pad - Math.min(1, Math.max(0, peak)) * (height - pad * 2),
    }));
  }, [bars, height]);

  const line = React.useMemo(
    () => 'M ' + points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L '),
    [points]
  );
  const area = `${line} L 320 ${height} L 0 ${height} Z`;

  const played = useSmoothProgress({ progress, duration, playing });

  const clipStyle = useAnimatedStyle(() => ({
    width: played.value * width,
  }));
  const dotStyle = useAnimatedStyle(() => {
    const n = points.length;
    let y = height / 2;
    if (n === 1) {
      y = points[0]!.y;
    } else if (n > 1) {
      const x = Math.min(1, Math.max(0, played.value)) * 320;
      const step = 320 / (n - 1);
      const i = Math.min(n - 2, Math.max(0, Math.floor(x / step)));
      const a = points[i]!;
      const b = points[i + 1]!;
      const t = Math.min(1, Math.max(0, (x - a.x) / Math.max(0.001, b.x - a.x)));
      y = a.y + (b.y - a.y) * t;
    }
    return {
      opacity: played.value > 0.002 ? 1 : 0,
      transform: [{ translateX: played.value * width - DOT / 2 }, { translateY: y - DOT / 2 }],
    };
  });

  const ticks = React.useMemo(() => timeTicks(duration), [duration]);
  /* Drop ticks whose labels would collide at this width. Work from the right so
   * the clip length is always the one that survives. */
  const visibleTicks = React.useMemo(() => {
    if (!(duration > 0) || width <= 0) return ticks.slice(0, 1);
    const kept: number[] = [];
    let lastX = Number.POSITIVE_INFINITY;
    for (let i = ticks.length - 1; i >= 0; i--) {
      const x = (ticks[i]! / duration) * width;
      if (lastX - x >= MIN_LABEL_GAP) {
        kept.unshift(ticks[i]!);
        lastX = x;
      }
    }
    /* Two ticks can still floor to the same clock label on a sub-second clip. */
    const seen = new Set<string>();
    const unique: number[] = [];
    for (let i = kept.length - 1; i >= 0; i--) {
      const label = clockLabel(kept[i]!);
      if (seen.has(label)) continue;
      seen.add(label);
      unique.unshift(kept[i]!);
    }
    return unique;
  }, [duration, ticks, width]);

  const graph = (
    <View
      style={{ height: height + AXIS_GAP + AXIS_H }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View style={{ height }}>
        <Svg width="100%" height={height} viewBox={`0 0 320 ${height}`} preserveAspectRatio="none">
          <PaintedPath
            d={line}
            fill="none"
            className="stroke-dim"
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>

        {width > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              { position: 'absolute', left: 0, top: 0, height, overflow: 'hidden' },
              clipStyle,
            ]}>
            <Svg
              width={width}
              height={height}
              viewBox={`0 0 320 ${height}`}
              preserveAspectRatio="none">
              <PaintedPath d={area} className="fill-pop" fillOpacity={0.13} />
              <PaintedPath
                d={line}
                fill="none"
                className="stroke-pop"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </Animated.View>
        ) : null}

        <Animated.View
          pointerEvents="none"
          className="bg-pop"
          style={[
            {
              position: 'absolute',
              left: 0,
              top: 0,
              width: DOT,
              height: DOT,
              borderRadius: DOT / 2,
            },
            dotStyle,
          ]}
        />

        {!playing ? (
          <View
            pointerEvents="none"
            className="absolute inset-0 items-center justify-center opacity-60">
            <Icon as={Play} size={20} className="text-foreground" />
          </View>
        ) : null}
      </View>

      <View
        style={{ height: AXIS_H, marginTop: AXIS_GAP }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        <View className="h-px bg-border" />
        {visibleTicks.map((t, i) => {
          const x = duration > 0 ? (t / duration) * width : 0;
          const first = i === 0;
          const last = i === visibleTicks.length - 1;
          const left = last
            ? width - LABEL_W
            : Math.max(0, Math.min(width - LABEL_W, x - LABEL_W / 2));

          return (
            <React.Fragment key={`${t}`}>
              <View
                className="absolute bg-dim"
                style={{
                  left: Math.max(0, Math.min(width - 1, x - 0.5)),
                  top: 0,
                  width: 1,
                  height: 3,
                }}
              />
              <Text
                style={{
                  position: 'absolute',
                  left,
                  top: 5,
                  width: LABEL_W,
                  textAlign: first ? 'left' : last ? 'right' : 'center',
                }}
                className={cn('font-mono text-xs', last ? 'text-foreground' : 'text-dim')}>
                {clockLabel(t)}
              </Text>
            </React.Fragment>
          );
        })}
      </View>
    </View>
  );

  if (!onPress) {
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {graph}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${playing ? 'Pause' : 'Play'} recording, ${clockLabel(duration)}`}
      className="py-0.5">
      {graph}
    </Pressable>
  );
}
