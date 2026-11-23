/* The "bozo" wordmark: solid text over a hatched patch, matching
 * components/panel-glyph.tsx's 45-degree hatching (see docs/STYLE.md).
 *
 * Clipped to the word's pre-measured ink bounds plus PADDING, with a background-
 * coloured stroke halo so the hatch stops short of the glyph outlines. */
import { GAP_MM as HATCH_GAP_MM, WEIGHT as HATCH_WEIGHT } from '~/components/hatch-weight';
import { mm } from '~/components/mm';
import { cssInterop } from 'nativewind';
import * as React from 'react';
import Svg, { ClipPath, Defs, G, Line, Rect, Text as SvgText } from 'react-native-svg';

/* react-native-svg elements take `fill`/`stroke` as real props, not a style
 * object, so plain Tailwind colour classes need routing there explicitly -
 * `nativeStyleToProp` treats `fill`/`stroke` as first-class style keys for
 * exactly this case. `target: false` means don't also forward a `style` prop
 * these components don't accept. */
const svgColor = { className: { target: false as const, nativeStyleToProp: { fill: 'fill' as const, stroke: 'stroke' as const } } };
const InkLine = cssInterop(Line, svgColor);
const StyledText = cssInterop(SvgText, svgColor);

/* The mockup's own text proportions (viewBox 0 0 312 168): 128px font,
 * -5 letter-spacing, baseline at y=130. Kept as ratios of `height` so the
 * word scales as one shape. */
const VB_H = 168;
const FONT_SIZE_R = 128 / VB_H;
const LETTER_SPACING_R = -5 / VB_H;

/* The word's actual ink bounds in that font/size, measured offline (see the
 * file header) relative to its own draw anchor - text-anchor "middle" on the
 * horizontal centreline, baseline on the vertical - and expressed as ratios
 * of `height` the same way the metrics above are. */
const INK_LEFT_R = -0.8114; // left edge, relative to the horizontal centre
const INK_TOP_R = -0.5566; // top edge (the "b" ascender), relative to the baseline
const INK_W_R = 1.6279;
const INK_H_R = 0.5643;

const HATCH_GAP = mm(HATCH_GAP_MM); // unscaled: the hatch does not grow with the word.
const PADDING = 6; // the hatch extends this far beyond the word's own ink, on every side.
const HALO = 2; // clearance the hatch stops short of each letter's real outline, within that box.
const MARGIN = 1; // antialiasing safety so the hatch's own edge doesn't clip against the canvas.

/* Everything a renderer needs to draw the mark at `height` dp, with no
 * knowledge of the ratios above. Shared with components/splash.tsx, whose
 * animated redraw must land on exactly this shape - duplicate the geometry
 * there and the two marks drift apart. */
export interface WordmarkGeometry {
  width: number;
  height: number;
  /* The hatched patch (also the clip rect), canvas-relative. */
  hatch: { x: number; y: number; w: number; h: number };
  /* Hatch strokes, hatch-box-relative: a line from (cx, y1) to (cx, y2)
   * rotated -45 about (cx, midY). Ordered left to right. */
  lines: { cx: number; y1: number; y2: number }[];
  midY: number;
  lineLength: number;
  /* Stroke width of the background-coloured halo behind the letters. */
  haloWidth: number;
  text: { x: number; y: number; fontSize: number; letterSpacing: number };
}

export function wordmarkGeometry(height: number): WordmarkGeometry {
  // The word's own ink bounds, relative to its (centre, baseline) draw anchor.
  const inkLeft = INK_LEFT_R * height;
  const inkTop = INK_TOP_R * height;
  const inkW = INK_W_R * height;
  const inkH = INK_H_R * height;

  // The hatch's box: the ink bounds, inflated by PADDING on every side.
  const hatchLeft = inkLeft - PADDING;
  const hatchTop = inkTop - PADDING;
  const hatchW = inkW + 2 * PADDING;
  const hatchH = inkH + 2 * PADDING;

  const width = hatchW + 2 * MARGIN;
  const canvasH = hatchH + 2 * MARGIN;
  // The hatch box's top-left sits at (MARGIN, MARGIN); reversing that against
  // its own (centre, baseline)-relative bounds gives the text anchor point.
  const textX = MARGIN - hatchLeft;
  const textY = MARGIN - hatchTop;

  const midY = hatchH / 2;
  const lineLength = hatchW + hatchH;
  const count = Math.ceil((hatchW + hatchH) / HATCH_GAP) + 1;
  const lines = Array.from({ length: count }, (_, i) => {
    const cx = -hatchH / 2 + i * HATCH_GAP;
    return { cx, y1: midY - lineLength / 2, y2: midY + lineLength / 2 };
  });

  return {
    width,
    height: canvasH,
    hatch: { x: MARGIN, y: MARGIN, w: hatchW, h: hatchH },
    lines,
    midY,
    lineLength,
    haloWidth: HALO * 2,
    text: {
      x: textX,
      y: textY,
      fontSize: FONT_SIZE_R * height,
      letterSpacing: LETTER_SPACING_R * height,
    },
  };
}

export function Wordmark({ height }: { height: number }) {
  const g = wordmarkGeometry(height);

  return (
    <Svg width={g.width} height={g.height} viewBox={`0 0 ${g.width} ${g.height}`}>
      <Defs>
        <ClipPath id="wordmarkHatch">
          <Rect x={g.hatch.x} y={g.hatch.y} width={g.hatch.w} height={g.hatch.h} />
        </ClipPath>
      </Defs>

      <G clipPath="url(#wordmarkHatch)">
        <Hatch x={g.hatch.x} y={g.hatch.y} lines={g.lines} midY={g.midY} />
      </G>

      {/* The halo: the same word, fattened by a stroke twice HALO wide (SVG
          centres a stroke on the path, so half of it - HALO - extends past
          the real letter edge) and painted in the page's own colour, which
          punches a letter-shaped hole in the hatch above. */}
      <StyledText
        x={g.text.x}
        y={g.text.y}
        textAnchor="middle"
        fontFamily="JetBrainsMono_700Bold"
        fontSize={g.text.fontSize}
        letterSpacing={g.text.letterSpacing}
        className="fill-background stroke-background"
        strokeWidth={g.haloWidth}>
        bozo
      </StyledText>

      {/* The real letters, crisp, on top of the halo. */}
      <StyledText
        x={g.text.x}
        y={g.text.y}
        textAnchor="middle"
        fontFamily="JetBrainsMono_700Bold"
        fontSize={g.text.fontSize}
        letterSpacing={g.text.letterSpacing}
        className="fill-foreground">
        bozo
      </StyledText>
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
}: {
  x: number;
  y: number;
  lines: WordmarkGeometry['lines'];
  midY: number;
}) {
  return (
    <G transform={`translate(${x}, ${y})`}>
      {lines.map((line, i) => (
        <InkLine
          key={i}
          x1={line.cx}
          y1={line.y1}
          x2={line.cx}
          y2={line.y2}
          transform={`rotate(-45 ${line.cx} ${midY})`}
          className="stroke-foreground"
          strokeWidth={HATCH_WEIGHT}
        />
      ))}
    </G>
  );
}
