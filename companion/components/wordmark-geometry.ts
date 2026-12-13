/* Everything a renderer needs to draw the bozo wordmark at a given height.
 *
 * Pure geometry, shared by the RN component, the splash animation and the
 * README hero. The ratios are measured from the mockup; do not eyeball them. */

/* The mockup's own text proportions (viewBox 0 0 312 168): 128px font,
 * -5 letter-spacing, baseline at y=130. Kept as ratios of `height` so the
 * word scales as one shape. */
const VB_H = 168;
const FONT_SIZE_R = 128 / VB_H;
const LETTER_SPACING_R = -5 / VB_H;

/* The word's actual ink bounds in that font/size, measured offline, relative to
 * its own draw anchor - text-anchor "middle" on the horizontal centreline,
 * baseline on the vertical - and expressed as ratios of `height`. */
const INK_LEFT_R = -0.8114; // left edge, relative to the horizontal centre
const INK_TOP_R = -0.5566; // top edge (the "b" ascender), relative to the baseline
const INK_W_R = 1.6279;
const INK_H_R = 0.5643;

const PADDING = 6; // the hatch extends this far beyond the word's own ink, on every side.
const HALO = 2; // clearance the hatch stops short of each letter's real outline, within that box.
const MARGIN = 1; // antialiasing safety so the hatch's own edge doesn't clip against the canvas.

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

export function wordmarkGeometry(height: number, hatchGap: number): WordmarkGeometry {
  const inkLeft = INK_LEFT_R * height;
  const inkTop = INK_TOP_R * height;
  const inkW = INK_W_R * height;
  const inkH = INK_H_R * height;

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
  const count = Math.ceil((hatchW + hatchH) / hatchGap) + 1;
  const lines = Array.from({ length: count }, (_, i) => {
    const cx = -hatchH / 2 + i * hatchGap;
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
