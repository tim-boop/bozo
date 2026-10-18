/* The "bozo" wordmark: solid text over a hatched patch, matching
 * components/panel-glyph.tsx's 45-degree hatching (see docs/STYLE.md).
 *
 * Clipped to the word's pre-measured ink bounds plus PADDING, with a background-
 * coloured stroke halo so the hatch stops short of the glyph outlines. */
import { GAP_MM as HATCH_GAP_MM, WEIGHT as HATCH_WEIGHT } from '~/components/hatch-weight';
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

const HATCH_GAP = HATCH_GAP_MM * (160 / 25.4); // panel-glyph.tsx's own spacing, converted once, unscaled.
const PADDING = 6; // the hatch extends this far beyond the word's own ink, on every side.
const HALO = 2; // clearance the hatch stops short of each letter's real outline, within that box.
const MARGIN = 1; // antialiasing safety so the hatch's own edge doesn't clip against the canvas.

export function Wordmark({ height }: { height: number }) {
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

  const w = hatchW + 2 * MARGIN;
  const h = hatchH + 2 * MARGIN;
  // The hatch box's top-left sits at (MARGIN, MARGIN); reversing that against
  // its own (centre, baseline)-relative bounds gives the text anchor point.
  const textX = MARGIN - hatchLeft;
  const textY = MARGIN - hatchTop;

  const fontSize = FONT_SIZE_R * height;
  const letterSpacing = LETTER_SPACING_R * height;

  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <Defs>
        <ClipPath id="wordmarkHatch">
          <Rect x={MARGIN} y={MARGIN} width={hatchW} height={hatchH} />
        </ClipPath>
      </Defs>

      <G clipPath="url(#wordmarkHatch)">
        <Hatch x={MARGIN} y={MARGIN} w={hatchW} h={hatchH} />
      </G>

      {/* The halo: the same word, fattened by a stroke twice HALO wide (SVG
          centres a stroke on the path, so half of it - HALO - extends past
          the real letter edge) and painted in the page's own colour, which
          punches a letter-shaped hole in the hatch above. */}
      <StyledText
        x={textX}
        y={textY}
        textAnchor="middle"
        fontFamily="JetBrainsMono_700Bold"
        fontSize={fontSize}
        letterSpacing={letterSpacing}
        className="fill-background stroke-background"
        strokeWidth={HALO * 2}>
        bozo
      </StyledText>

      {/* The real letters, crisp, on top of the halo. */}
      <StyledText
        x={textX}
        y={textY}
        textAnchor="middle"
        fontFamily="JetBrainsMono_700Bold"
        fontSize={fontSize}
        letterSpacing={letterSpacing}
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
function Hatch({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const count = Math.ceil((w + h) / HATCH_GAP) + 1;
  const length = w + h;
  return (
    <G transform={`translate(${x}, ${y})`}>
      {Array.from({ length: count }, (_, i) => {
        const cx = -h / 2 + i * HATCH_GAP;
        return (
          <InkLine
            key={i}
            x1={cx}
            y1={h / 2 - length / 2}
            x2={cx}
            y2={h / 2 + length / 2}
            transform={`rotate(-45 ${cx} ${h / 2})`}
            className="stroke-foreground"
            strokeWidth={HATCH_WEIGHT}
          />
        );
      })}
    </G>
  );
}
