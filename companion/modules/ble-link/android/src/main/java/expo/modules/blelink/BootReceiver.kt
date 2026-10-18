package expo.modules.blelink

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.facebook.react.HeadlessJsTaskService

/* Brings the standing link back without anyone opening the app.
 *
 * Until this existed, BleLinkService was only ever started from an effect in
 * src/state/device.tsx - which needs a React tree, which needs the app to be on
 * screen. So the link survived being swiped out of recents, but not a reboot: the
 * phone came back up, nothing started the service, and the board's next REQUEST sat
 * Pending until the user happened to open the app. "Permanently in the background"
 * has to mean across a restart or it means very little.
 *
 * MY_PACKAGE_REPLACED is here for the same reason at a smaller scale: installing a
 * new build kills the service, and without this the link stays down until the app is
 * launched by hand.
 *
 * The service type is what makes this legal. Android 15 forbids a BOOT_COMPLETED
 * receiver from starting foreground services of type dataSync, camera, mediaPlayback,
 * phoneCall, mediaProjection or microphone; "connectedDevice", which is what this
 * service declares, is not on that list. Do not change the type without re-reading
 * that list - it fails at boot, on the user's phone, silently. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Unit
      else -> return
    }
    /* Logged on BOTH paths on purpose. A receiver that does nothing looks identical
     * to a receiver that never fired, and the only chance to tell them apart is a
     * line in logcat from a boot nobody was watching:
     *   adb logcat -d -s BleLink:*                 */
    if (!BleLinkService.isEnabled(context)) {
      Log.i("BleLink", "${intent.action}: link not enabled, nothing to start")
      return
    }
    Log.i("BleLink", "${intent.action}: restarting the standing link")

    /* RN's own instruction for starting a HeadlessJsTaskService from a receiver:
     * take the wake lock before onReceive returns, or the device can sleep in the
     * gap before the service has a JS context to hold it awake. */
    HeadlessJsTaskService.acquireWakeLockNow(context)

    try {
      BleLinkService.start(context)
    } catch (err: Exception) {
      /* A throw here is not one failure, it is a crash loop - Android re-delivers
       * the broadcast, and the WAKE_LOCK bug in this module's history showed what
       * that looks like from the outside (a phone chewing battery with no app
       * running). Losing the link until the app is next opened is strictly better,
       * and leaves a line in logcat saying why. */
      Log.w("BleLink", "could not start the link at ${intent.action}", err)
    }
  }
}
