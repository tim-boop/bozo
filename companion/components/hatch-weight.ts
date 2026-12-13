/* Shared hatch geometry between panel-glyph.tsx and wordmark.tsx so their
 * 45-degree hatching stays visually matched (see ../../DESIGN.md).
 *
 * `GAP_MM` is the physical hatch spacing in millimetres.
 * `WEIGHT` is tuned explicitly rather than using `StyleSheet.hairlineWidth` so
 * SVG diagonal strokes in wordmark.tsx match RN View bars in panel-glyph.tsx. */
export const GAP_MM = 3.2;
export const WEIGHT = 0.4;
