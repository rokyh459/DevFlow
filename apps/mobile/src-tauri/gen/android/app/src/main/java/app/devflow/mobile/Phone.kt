package app.devflow.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject

/** What this phone allows DevFlow, and the way to Android's own pages to change it (Settings, On this phone). */
object Phone {
    fun state(context: Context): JSONObject = JSONObject()
        .put("notifications", NotificationManagerCompat.from(context).areNotificationsEnabled())
        .put("background", context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName))
        .put("maker", Build.MANUFACTURER)
        .put("checks", Checks.of(context).json())

    // Not from a store, whose rules keep the question for a few kinds of apps.
    @SuppressLint("BatteryLife")
    fun ask(context: Context, what: String) {
        val app = Uri.parse("package:${context.packageName}")
        val first = when (what) {
            "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            "background" -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app)
            else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
        }
        try { context.startActivity(first.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        // Some makers took the page out: the app's own page leads there too.
        catch (e: Exception) { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}
