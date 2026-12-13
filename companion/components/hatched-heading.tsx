import { GAP_MM, WEIGHT as HATCH_WEIGHT } from '~/components/hatch-weight';
import { mm } from '~/components/mm';
import { useDrawingColors } from '~/lib/drawing-colors';
import * as React from 'react';
import Svg, { ClipPath, Defs, G, Line, Rect, Text as SvgText } from 'react-native-svg';

/* A page title set like the wordmark: JetBrains Mono 700, a 45-degree hatch and
 * a background halo. The patch is sized from the mono advance. */
let nextClip = 0;

export function HatchedHeading({ word, fontSize = 34 }: { word: string; fontSize?: number }) {
  const { fg, bg } = useDrawingColors();
  const clipId = React.useRef<string | null>(null);
  if (clipId.current === null) clipId.current = `hatched-title-${++nextClip}`;

  const letterSpacing = -1.2;
  const pad = 5;
  const textWidth = Math.max(
    1,
    word.length * fontSize * 0.6 + letterSpacing * Math.max(0, word.length - 1)
  );
  const width = Math.ceil(textWidth + pad * 2);
  const height = Math.ceil(fontSize * 1.45);
  const gap = Math.max(8, mm(GAP_MM));
  const midY = height / 2;
  const lineLength = width + height;
  const count = Math.ceil((width + height) / gap) + 1;
  const textY = Math.round(height * 0.78);

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} accessibilityLabel={word}>
      <Defs>
        <ClipPath id={clipId.current}>
          <Rect x="0" y="0" width={width} height={height} />
        </ClipPath>
      </Defs>
      <G clipPath={`url(#${clipId.current})`}>
        {Array.from({ length: count }, (_, i) => {
          const cx = -height / 2 + i * gap;
          return (
            <Line
              key={i}
              x1={cx}
              y1={midY - lineLength / 2}
              x2={cx}
              y2={midY + lineLength / 2}
              transform={`rotate(-45 ${cx} ${midY})`}
              stroke={fg}
              strokeWidth={HATCH_WEIGHT}
            />
          );
        })}
      </G>
      <SvgText
        x={pad}
        y={textY}
        fontFamily="JetBrainsMono_700Bold"
        fontSize={fontSize}
        letterSpacing={letterSpacing}
        textLength={textWidth}
        lengthAdjust="spacingAndGlyphs"
        fill={bg}
        stroke={bg}
        strokeWidth={5.5}>
        {word}
      </SvgText>
      <SvgText
        x={pad}
        y={textY}
        fontFamily="JetBrainsMono_700Bold"
        fontSize={fontSize}
        letterSpacing={letterSpacing}
        textLength={textWidth}
        lengthAdjust="spacingAndGlyphs"
        fill={fg}>
        {word}
      </SvgText>
    </Svg>
  );
}
