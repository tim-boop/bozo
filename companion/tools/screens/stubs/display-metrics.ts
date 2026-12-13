/* Screenshot-only display metrics: the browser has no xdpi, so the panel glyph
 * falls back to the same 160dp/inch assumption it uses on iOS. */

export function screenDpi(): number | null {
  return null;
}
