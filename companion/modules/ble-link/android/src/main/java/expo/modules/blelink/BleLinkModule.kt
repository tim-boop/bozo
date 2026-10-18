package expo.modules.blelink

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/* The JS handle on BleLinkService. Deliberately stateless: the service is the thing
 * that persists, and asking Android whether it is running is more truthful than
 * caching a flag that a process death would invalidate. */
class BleLinkModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BleLink")

    Function("start") {
      BleLinkService.start(context)
    }

    Function("stop") {
      BleLinkService.stop(context)
    }

    /* Board state, for the ongoing notification. The phone cannot infer it: on an
     * hourly cadence the link is down ~99% of the time, so "not connected" is the
     * normal healthy state and tells the user nothing. */
    Function("setStatus") { title: String, text: String ->
      BleLinkService.setStatus(context, title, text)
    }

    Function("isRunning") {
      @Suppress("DEPRECATION") // getRunningServices still reports our OWN services.
      val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      manager.getRunningServices(Int.MAX_VALUE).any {
        it.service.className == BleLinkService::class.java.name
      }
    }

    /* A foreground service is exempt from Doze, but not from App Standby buckets:
     * an app Android has decided is "restricted" can still have its service stopped,
     * and the user sees a link that worked for a day and then quietly didn't. This
     * is the one setting that prevents it, and only the user can grant it. */
    Function("isBatteryOptimised") {
      val manager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      /* Named and inverted in two steps rather than one `!`-prefixed expression:
       * Kotlin will not parse a statement that opens with `!` on the line after an
       * `as` cast. The UI acts on "still optimised", so that is what is returned. */
      val exempt = manager.isIgnoringBatteryOptimizations(context.packageName)
      exempt.not()
    }

    Function("requestBatteryExemption") {
      val intent =
        Intent(
          Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
          Uri.parse("package:${context.packageName}"),
        )
      /* Prefer the activity so the system dialog appears over the app. Falling back
       * to the application context needs NEW_TASK or Android throws. */
      val activity = appContext.currentActivity
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
      }
    }
  }

  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "no react context" }
}
