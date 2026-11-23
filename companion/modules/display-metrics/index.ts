/* The screen's physical dpi, or null where the platform will not tell us.
 *
 * Android only: iOS has no equivalent API, so the panel drawing keeps its 160dp/inch
 * assumption there. Optional rather than required so a missing native module is a
 * fallback, not a crash at import time. */

import { requireOptionalNativeModule } from 'expo-modules-core';

const native = requireOptionalNativeModule<{ xdpi(): number }>('DisplayMetrics');

export function screenDpi(): number | null {
  const dpi = native?.xdpi();
  return typeof dpi === 'number' && Number.isFinite(dpi) && dpi > 0 ? dpi : null;
}
