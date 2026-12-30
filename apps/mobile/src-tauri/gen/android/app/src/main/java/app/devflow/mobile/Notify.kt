package app.devflow.mobile

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

/** chrome.notifications on the phone. What a tap or a button does is decided in packages/worker/src/notifications.ts. */
object Notify {
    const val ID = "notification"
    const val BUTTON = "button"
    /** The page a tap opens, for what isn't about one notification. */
    const val PAGE = "page"
    private const val GROUP = "devflow"
    /** The number of the one that stays while DevFlow keeps running. */
    const val RUNNING = 3

    private fun channels(context: Context) = context.getSystemService(NotificationManager::class.java).createNotificationChannels(listOf(
        NotificationChannel("high", context.getString(R.string.channel_high), NotificationManager.IMPORTANCE_HIGH),
        NotificationChannel("normal", context.getString(R.string.channel_normal), NotificationManager.IMPORTANCE_DEFAULT),
        NotificationChannel("silent", context.getString(R.string.channel_silent), NotificationManager.IMPORTANCE_LOW),
        // As quiet as Android lets it be: it is always there.
        NotificationChannel("running", context.getString(R.string.channel_running), NotificationManager.IMPORTANCE_MIN).apply { setShowBadge(false) }))

    fun allowed(context: Context) = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun show(context: Context, n: JSONObject) {
        if (!allowed(context)) return
        channels(context)
        val id = n.getString("id")
        // The address makes each one's intents its own; without it Android would reuse the first's.
        fun intent(cls: Class<*>, part: String) = Intent(context, cls).setData(Uri.parse("devflow:$id/$part")).putExtra(ID, id)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val body = n.getString("body")
        val b = NotificationCompat.Builder(context, if (n.getBoolean("silent")) "silent" else if (n.getBoolean("high")) "high" else "normal")
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(n.getString("title")).setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setSubText(n.getString("from").ifEmpty { null })
            .setAutoCancel(true).setGroup(GROUP).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
            .setContentIntent(PendingIntent.getActivity(context, 0, intent(MainActivity::class.java, "open").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags))
            .setDeleteIntent(PendingIntent.getBroadcast(context, 0, intent(NotificationReceiver::class.java, "close"), flags))
        val buttons = n.getJSONArray("buttons")
        for (i in 0 until buttons.length()) {
            val button = buttons.getJSONObject(i)
            b.addAction(0, button.getString("title"), if (button.getBoolean("opens"))
                PendingIntent.getActivity(context, 0, intent(MainActivity::class.java, "$i").putExtra(BUTTON, i).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags)
            else PendingIntent.getBroadcast(context, 0, intent(NotificationReceiver::class.java, "$i").putExtra(BUTTON, i), flags))
        }
        @Suppress("MissingPermission")
        NotificationManagerCompat.from(context).notify(id, 1, b.build())
        group(context, null)
    }

    /** Stays while KeepRunning does; a tap opens where it is turned off. */
    fun running(context: Context): Notification {
        channels(context)
        val open = Intent(context, MainActivity::class.java).setData(Uri.parse("devflow:running")).putExtra(PAGE, "#/settings/phone").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return NotificationCompat.Builder(context, "running").setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.running_title)).setContentText(context.getString(R.string.running_text))
            .setOngoing(true).setShowWhen(false).setPriority(NotificationCompat.PRIORITY_MIN)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build()
    }

    fun clear(context: Context, id: String) {
        NotificationManagerCompat.from(context).cancel(id, 1)
        group(context, id)
    }

    /** Several fold into one that opens DevFlow's list. Android's own group would only start the app. */
    fun group(context: Context, gone: String?) {
        if (!allowed(context)) return
        val all = NotificationManagerCompat.from(context)
        val names = all.activeNotifications.filter { it.id == 1 && it.tag != gone }.map { it.notification.extras.getCharSequence(NotificationCompat.EXTRA_TITLE) ?: "" }
        if (names.size < 2) return all.cancel(GROUP, 2)
        val open = Intent(context, MainActivity::class.java).setData(Uri.parse("devflow:list")).putExtra(PAGE, "#/notifications").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val lines = NotificationCompat.InboxStyle()
        names.forEach { lines.addLine(it) }
        @Suppress("MissingPermission")
        all.notify(GROUP, 2, NotificationCompat.Builder(context, "silent").setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.app_name)).setContentText(names.joinToString(", ")).setStyle(lines)
            .setGroup(GROUP).setGroupSummary(true).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)).build())
    }
}

/** A button, or swiped away. */
class NotificationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(Notify.ID) ?: return
        val button = intent.getIntExtra(Notify.BUTTON, -1)
        if (button < 0) Notify.group(context, id)
        // Swiped away with the app closed: nothing to do that would be worth starting the background for.
        if (button < 0 && !MainActivity.visible) return
        // The database is written after this returns: Android leaves the process up for as long as the answer is pending.
        val pending = goAsync()
        var open = true
        val finish = { if (open) { open = false; pending.finish() } }
        Background.notification(context, id, if (button < 0) "close" else button)
        if (button < 0) return finish()
        // Gone at once, as the person expects; the background may take a moment to start.
        Notify.clear(context, id)
        val run = Background.run(context, "button") { finish() }
        // Android gives a receiver about ten seconds. What isn't done by then the worker does.
        Handler(Looper.getMainLooper()).postDelayed({ if (open) { Background.giveUp(run); finish() } }, 9_000)
        // What was checked off goes to the backup.
        if (!MainActivity.visible) SyncWorker.leave(context)
    }
}
