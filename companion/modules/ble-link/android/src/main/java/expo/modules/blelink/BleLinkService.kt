package expo.modules.blelink

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/* A foreground service whose entire job is to keep a HEADLESS JS TASK alive.
 *
 * Why it has to be headless rather than just a plain foreground service: React
 * Native stops running JS timers when the app is backgrounded. From RN's own
 * JavaTimerManager.kt - onHostPause() sets isPaused, and every timer path is
 * guarded by `isPaused.get() && !isRunningTasks.get()`. The ONLY thing that clears
 * isRunningTasks is onHeadlessJsTaskStart(). So without an active headless task,
 * setTimeout never fires once the app leaves the screen, and any BLE code that
 * waits on a deadline (sync.ts's until()/sleep()) hangs forever after connecting.
 * That was a measured bug here, not a theory.
 *
 * Keeping the process alive is the other half. A foreground service is what buys
 * exemption from Doze and the cached-app freezer, and Android 14+ additionally
 * demands the service declare a TYPE - "connectedDevice", declared in this module's
 * manifest, is the one for holding a link to a Bluetooth peripheral.
 *
 * A HEADLESS TASK IS JS, which is the thing worth remembering here: on a debug
 * build there is no JS in the APK, so this service can only run while Metro is
 * reachable. The standing link is a RELEASE-build feature; see docs/BUILD.md. */
class BleLinkService : HeadlessJsTaskService() {

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      startForeground(NOTIFICATION_ID, buildNotification())
    } catch (err: SecurityException) {
      /* Android 14+ will not promote a connectedDevice service unless one of the
       * Bluetooth permissions is granted right now, and revoking it in Settings is
       * exactly what our own error message tells people to do. Uncaught, this kills
       * the process: "bozo keeps stopping". */
      Log.w("BleLink", "no Bluetooth permission; the link stands down", err)
      stopSelf()
      return START_NOT_STICKY
    }
    super.onStartCommand(intent, flags, startId)
    /* START_STICKY so Android brings the link back after it kills us for memory.
     * A restart arrives with a null intent, which getTaskConfig handles. */
    return START_STICKY
  }

  /* timeout = 0 means "no deadline". This task is meant to live as long as the
   * service does - it is a standing listener, not a unit of work - and RN keeps
   * timers running for exactly as long as it is registered. */
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    HeadlessJsTaskConfig(
      TASK_KEY,
      Arguments.createMap(),
      0,
      /* allowedInForeground = */ true,
    )

  private fun buildNotification(): Notification = buildNotification(statusTitle, statusText)

  private fun buildNotification(title: String, text: String): Notification {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      /* IMPORTANCE_LOW: no sound, no heads-up. Android will not let this
       * notification be hidden - it is the honest price of the service - but it can
       * at least be silent and collapsed. */
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Display link", NotificationManager.IMPORTANCE_LOW)
          .apply { setShowBadge(false) },
      )
    }

    // Tapping it opens the app rather than doing nothing.
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val pending = launch?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    }

    return Notification.Builder(this, CHANNEL_ID)
      .setContentTitle(title)
      .setContentText(text)
      // Not applicationInfo.icon: the status bar renders a small icon as a flat
      // white silhouette from its alpha channel, and the full-colour launcher
      // icon has no transparency to extract - it would render as a solid block.
      .setSmallIcon(R.drawable.ic_notification)
      .setOngoing(true)
      .apply { pending?.let { setContentIntent(it) } }
      .build()
  }

  companion object {
    /* Must match the name passed to AppRegistry.registerHeadlessTask in JS. */
    const val TASK_KEY = "BleLink"

    /* What the notification currently says. Held here rather than passed through
     * the service intent because the updates come from JS while the service is
     * already running, and rebinding a running foreground service to change one
     * string is not worth it.
     *
     * The default is the honest state before the board has said anything: the
     * link is listening, and whether the board is awake is not yet known. */
    private var statusTitle: String = "Listening for your display"
    private var statusText: String = "So it can fetch days you page to."

    /* Re-issue the notification with new text. A no-op unless the service is up -
     * notifying NOTIFICATION_ID with no foreground service behind it would post a
     * stray notification the user cannot dismiss. */
    fun setStatus(context: Context, title: String, text: String) {
      statusTitle = title
      statusText = text
      /* Only while the user actually wants the link. notify() with no foreground
       * service behind this id would post a stray ongoing notification that cannot
       * be dismissed. */
      if (!isEnabled(context)) return
      val manager =
        context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      /* Build against the application context: this is called from the module, which
       * may outlive any one service instance. */
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val pending = launch?.let {
        PendingIntent.getActivity(
          context,
          0,
          it,
          PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
      }
      val n = Notification.Builder(context, CHANNEL_ID)
        .setContentTitle(title)
        .setContentText(text)
        .setSmallIcon(R.drawable.ic_notification)
        .setOngoing(true)
        .apply { pending?.let { setContentIntent(it) } }
        .build()
      manager.notify(NOTIFICATION_ID, n)
    }
    private const val CHANNEL_ID = "ble-link"
    private const val NOTIFICATION_ID = 4711

    /* The user's "keep listening" intent, mirrored natively.
     *
     * It has to live here rather than be read back out of the app's settings,
     * because the only readers that matter run with no JS: BootReceiver, after a
     * reboot or a reinstall, has to decide whether to start this service before any
     * React context exists, and the settings document is an AsyncStorage row - a
     * SQLite database owned by the JS side. Writing the flag at the same moment the
     * service is started or stopped keeps the mirror honest by construction. */
    private const val PREFS = "ble-link"
    private const val KEY_ENABLED = "enabled"

    private fun prefs(context: Context) =
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** True when the user last asked for the link, whether or not it runs now. */
    fun isEnabled(context: Context): Boolean =
      prefs(context).getBoolean(KEY_ENABLED, false)

    fun start(context: Context) {
      /* Checked before the mirror is written: a service that cannot reach
       * startForeground must not leave "enabled" set, or every boot retries it. The
       * app's effect starts it again the next time it opens with the permission
       * back, so standing down here is not permanent. */
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) !=
        PackageManager.PERMISSION_GRANTED
      ) {
        prefs(context).edit().putBoolean(KEY_ENABLED, false).apply()
        return
      }
      prefs(context).edit().putBoolean(KEY_ENABLED, true).apply()
      val intent = Intent(context, BleLinkService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    }

    fun stop(context: Context) {
      prefs(context).edit().putBoolean(KEY_ENABLED, false).apply()
      context.stopService(Intent(context, BleLinkService::class.java))
    }
  }
}
