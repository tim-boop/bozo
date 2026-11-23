package expo.modules.displaymetrics

import android.content.Context
import android.util.DisplayMetrics
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/* The panel's real dpi, which nothing in React Native exposes.
 *
 * PixelRatio.get() is the DENSITY BUCKET - a rounded number an OEM picks to make UI
 * feel right - not the physical pixels per inch. The Realme 6 reports density 3.0
 * for a 405 dpi panel, so anything sized in millimetres comes out ~19% too large.
 * DisplayMetrics.xdpi is what the platform knows about the glass itself.
 *
 * getRealMetrics is deprecated but is the only form that works from minSdk 24 up;
 * the replacements (currentWindowMetrics, Context.display) are API 30+ and can
 * return null off an activity context. */
class DisplayMetricsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DisplayMetrics")

    /* Physical pixels per inch, or 0.0 when this platform will not say. Callers
     * treat 0.0 as "unknown" and fall back to the 160dp/inch assumption. */
    Function("xdpi") {
      val context = appContext.reactContext ?: return@Function 0.0
      val manager = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
        ?: return@Function 0.0
      val metrics = DisplayMetrics()
      @Suppress("DEPRECATION")
      manager.defaultDisplay.getRealMetrics(metrics)
      if (metrics.xdpi.isFinite() && metrics.xdpi > 0f) metrics.xdpi.toDouble() else 0.0
    }
  }
}
