/* Cold-start splash: the plain wordmark holds, the hatch draws over it, then
 * the mark fades - continuing the native splash, which shows the same mark
 * until the fonts are in. Mounted once per process start, so resuming never
 * replays it.
 *
 * Colours follow the system scheme (the native splash picked its ground from
 * the system), hence lib/nav-colors.ts rather than classNames. */
import { WEIGHT as HATCH_WEIGHT } from '~/components/hatch-weight';
import { wordmarkGeometry } from '~/components/wordmark';
import { NAV } from '~/lib/nav-colors';
import { StatusBar } from 'expo-status-bar';
import * as React from 'react';
import { Animated, StyleSheet, useColorScheme } from 'react-native';
import Svg, { ClipPath, Defs, G, Line, Rect, Text as SvgText } from 'react-native-svg';

/* 72, not the header's 68: at this height the mark is 131.2 dp wide, which is
 * app.json's splash imageWidth - the drawn mark continues the native splash. */
const HEIGHT = 72;
const HOLD_MS = 200; // the plain wordmark, before the hatch starts
const DRAW_MS = 900; // hatch sweep
const AFTER_HOLD_MS = 220; // the finished mark, before the fade
const FADE_MS = 240;

/* Fractions of the sweep: a line starts when the sweep reaches it and takes
 * LINE_WINDOW, so the last one ends at SWEEP_END + LINE_WINDOW. */
const SWEEP_END = 0.7;
const LINE_WINDOW = 0.3;

const AnimatedLine = Animated.createAnimatedComponent(Line);

export function SplashOverlay({
  ready,
  onFinish,
}: {
  /* Fonts loaded - start the hatch. The plain mark is already on screen. */
  ready: boolean;
  onFinish: () => void;
}) {
  const scheme = useColorScheme();
  const c = scheme === 'dark' ? NAV.dark : NAV.light;
  const fade = React.useRef(new Animated.Value(1)).current;
  const [drawn, setDrawn] = React.useState(false);
  const handleDrawn = React.useCallback(() => setDrawn(true), []);

  React.useEffect(() => {
    if (!ready || !drawn) return;
    const anim = Animated.sequence([
      Animated.delay(AFTER_HOLD_MS),
      Animated.timing(fade, { toValue: 0, duration: FADE_MS, useNativeDriver: true }),
    ]);
    anim.start(({ finished }) => finished && onFinish());
    return () => anim.stop();
  }, [ready, drawn, fade, onFinish]);

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: c.bg, opacity: fade }]}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {/* Only once the fonts are in (the native splash still covers before
          that): text created with a missing font keeps its fallback typeface. */}
      {ready && <DrawingWordmark fg={c.fg} bg={c.bg} onDrawn={handleDrawn} />}
    </Animated.View>
  );
}

function DrawingWordmark({ fg, bg, onDrawn }: { fg: string; bg: string; onDrawn: () => void }) {
  const g = React.useMemo(() => wordmarkGeometry(HEIGHT), []);
  const progress = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    const anim = Animated.sequence([
      Animated.delay(HOLD_MS),
      Animated.timing(progress, { toValue: 1, duration: DRAW_MS, useNativeDriver: false }),
    ]);
    anim.start(({ finished }) => finished && onDrawn());
    return () => anim.stop();
  }, [progress, onDrawn]);

  return (
    <Svg width={g.width} height={g.height} viewBox={`0 0 ${g.width} ${g.height}`}>
      <Defs>
        <ClipPath id="splashHatch">
          <Rect x={g.hatch.x} y={g.hatch.y} width={g.hatch.w} height={g.hatch.h} />
        </ClipPath>
      </Defs>

      {/* Hatch first, letters over it (wordmark.tsx's construction): the halo
          is painted from the start, so it punches each hatch line as it draws. */}
      <G clipPath="url(#splashHatch)">
        <G transform={`translate(${g.hatch.x}, ${g.hatch.y})`}>
          {g.lines.map((line, i) => {
            const start = (i / g.lines.length) * SWEEP_END;
            const dashoffset = progress.interpolate({
              inputRange: [start, Math.min(start + LINE_WINDOW, 1)],
              outputRange: [g.lineLength, 0],
              extrapolate: 'clamp',
            });
            return (
              <AnimatedLine
                key={i}
                x1={line.cx}
                y1={line.y1}
                x2={line.cx}
                y2={line.y2}
                transform={`rotate(-45 ${line.cx} ${g.midY})`}
                stroke={fg}
                strokeWidth={HATCH_WEIGHT}
                strokeDasharray={g.lineLength}
                strokeDashoffset={dashoffset}
              />
            );
          })}
        </G>
      </G>

      <SvgText
        x={g.text.x}
        y={g.text.y}
        textAnchor="middle"
        fontFamily="JetBrainsMono_700Bold"
        fontSize={g.text.fontSize}
        letterSpacing={g.text.letterSpacing}
        fill={bg}
        stroke={bg}
        strokeWidth={g.haloWidth}>
        bozo
      </SvgText>
      <SvgText
        x={g.text.x}
        y={g.text.y}
        textAnchor="middle"
        fontFamily="JetBrainsMono_700Bold"
        fontSize={g.text.fontSize}
        letterSpacing={g.text.letterSpacing}
        fill={fg}>
        bozo
      </SvgText>
    </Svg>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
});
