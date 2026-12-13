/* The "bozo" wordmark: solid text over a hatched patch, matching
 * components/panel-glyph.tsx's 45-degree hatching (see ../../DESIGN.md).
 *
 * Clipped to the word's pre-measured ink bounds plus PADDING, with a background-
 * coloured stroke halo so the hatch stops short of the glyph outlines. */
import { GAP_MM, WEIGHT as HATCH_WEIGHT } from '~/components/hatch-weight';
import { mm } from '~/components/mm';
import {
  wordmarkGeometry as geometry,
  type WordmarkGeometry,
} from '~/components/wordmark-geometry';
import { useDrawingColors } from '~/lib/drawing-colors';
import * as React from 'react';
import Svg, { ClipPath, Defs, G, Line, Rect, Text as SvgText } from 'react-native-svg';

const HATCH_GAP = mm(GAP_MM); // unscaled: the hatch does not grow with the word.

export function wordmarkGeometry(height: number): WordmarkGeometry {
  return geometry(height, HATCH_GAP);
}

export function Wordmark({ height }: { height: number }) {
  const g = wordmarkGeometry(height);
  const { fg, bg } = useDrawingColors();

  return (
    <Svg width={g.width} height={g.height} viewBox={`0 0 ${g.width} ${g.height}`}>
      <Defs>
        <ClipPath id="wordmarkHatch">
          <Rect x={g.hatch.x} y={g.hatch.y} width={g.hatch.w} height={g.hatch.h} />
        </ClipPath>
      </Defs>

      <G clipPath="url(#wordmarkHatch)">
        <Hatch x={g.hatch.x} y={g.hatch.y} lines={g.lines} midY={g.midY} colour={fg} />
      </G>

      {/* The halo: the same word, fattened by a stroke twice HALO wide (SVG
          centres a stroke on the path, so half of it - HALO - extends past
          the real letter edge) and painted in the page's own colour, which
          punches a letter-shaped hole in the hatch above. */}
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

      {/* The real letters, crisp, on top of the halo. */}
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

/* Mirrors panel-glyph.tsx's Hatch() - same rotation, same literal gap - so
 * the mark and the device drawing below it read as the same material. Solid
 * ink rather than the glyph's muted, 30%-opacity case colour: this is the
 * logo, not a description of plastic. */
function Hatch({
  x,
  y,
  lines,
  midY,
  colour,
}: {
  x: number;
  y: number;
  lines: WordmarkGeometry['lines'];
  midY: number;
  colour: string;
}) {
  return (
    <G transform={`translate(${x}, ${y})`}>
      {lines.map((line, i) => (
        <Line
          key={i}
          x1={line.cx}
          y1={line.y1}
          x2={line.cx}
          y2={line.y2}
          transform={`rotate(-45 ${line.cx} ${midY})`}
          stroke={colour}
          strokeWidth={HATCH_WEIGHT}
        />
      ))}
    </G>
  );
}
