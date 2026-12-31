package app.devflow.mobile

import android.app.AlarmManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * "Keep running": a check every 5 minutes, which Android only allows an app that shows a notification all the time. An
 * alarm wakes the phone for each one, and also brings this back when Android ended it; SyncWorker's check is a second way.
 */
class KeepRunning : Service() {
    private val main = Handler(Looper.getMainLooper())
    private var looking = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // First of all: Android stops an app whose service was started this way and doesn't show itself.
        try {
            ServiceCompat.startForeground(this, Notify.RUNNING, Notify.running(this), if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0)
        } catch (e: Exception) {
            Log.w("DevFlow", "Keep running: not now (${e.message})")
            stopSelf()
            return START_NOT_STICKY
        }
        if (!Checks.of(this).keep) { stopSelf(); return START_NOT_STICKY }
        up = true
        arm(this)
        if (intent?.action == LOOK) look()
        return START_STICKY
    }

    override fun onDestroy() { up = false; super.onDestroy() }

    private fun look() {
        // Open, the background works by itself.
        if (looking || MainActivity.visible || !Checks.of(this).mayUseNetwork(this)) return
        looking = true
        val began = System.currentTimeMillis()
        // The alarm keeps the phone awake only until onStartCommand returns.
        val awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "devflow:check")
        awake.acquire(MOST + 5_000)
        var tooSlow: Runnable? = null
        val over = { how: String ->
            tooSlow?.let { main.removeCallbacks(it) }
            looking = false
            if (awake.isHeld) awake.release()
            Log.i("DevFlow", "Background run (keep): $how, ${System.currentTimeMillis() - began} ms")
        }
        val run = Background.run(this, "check") { over(it ?: "done") }
        tooSlow = Runnable { Background.giveUp(run); over("too slow") }.also { main.postDelayed(it, MOST) }
    }

    companion object {
        private const val LOOK = "look"
        private const val EVERY = 5 * 60_000L
        private const val MOST = 3 * 60_000L
        /** It is there now, so the worker has nothing to check. */
        @Volatile var up = false
            private set

        /** Starts or stops it, as chosen. Started twice is started once. */
        fun follow(context: Context) {
            if (!Checks.of(context).keep) {
                context.getSystemService(AlarmManager::class.java).cancel(alarm(context))
                context.stopService(Intent(context, KeepRunning::class.java))
                return
            }
            // Android refuses it at some moments with the app closed. The next alarm or the app brings it back.
            try { ContextCompat.startForegroundService(context, Intent(context, KeepRunning::class.java)) } catch (e: Exception) { Log.w("DevFlow", "Keep running: not now (${e.message})"); arm(context) }
        }

        private fun alarm(context: Context) = PendingIntent.getForegroundService(context, 0, Intent(context, KeepRunning::class.java).setAction(LOOK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        private fun arm(context: Context) {
            val alarms = context.getSystemService(AlarmManager::class.java)
            val at = SystemClock.elapsedRealtime() + EVERY
            if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(context))
            else alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(context))
        }
    }
}
