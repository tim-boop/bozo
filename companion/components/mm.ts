/* Millimetres to dp, at the screen's real density: xdpi is the only honest number,
 * because PixelRatio.get() is a rounded bucket (the Realme 6 claims 480 dpi for a
 * 405 dpi panel, drawing mm-sized art ~19% large). Where the platform will not give
 * an xdpi - iOS, or an OEM that rounds it too - the 160dp/inch assumption stands, so
 * a phone that was already right stays right. */

import { PixelRatio } from 'react-native';
import { screenDpi } from '../modules/display-metrics';

const DP_PER_MM = (() => {
  const dpi = screenDpi();
  if (!dpi) return 160 / 25.4;
  const derived = dpi / 25.4 / PixelRatio.get();
  return Number.isFinite(derived) && derived > 0 ? derived : 160 / 25.4;
})();

export const mm = (n: number) => n * DP_PER_MM;
