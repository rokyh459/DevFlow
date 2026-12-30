package app.devflow.mobile

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reminders at their time, with the app closed and without its web view. The background plans the coming days
 * (mobile/web/reminders.ts) and this keeps them, arms Android for the next one only, and shows them. Each rings once.
 */
object Reminders {
    private const val PLANNED = "android:reminders"
    private const val RUNG = "android:rung"
    private const val KEPT = 2 * 24 * 3_600_000L

    private fun read(key: String) = Store.get("local", listOf(key)).optString(key).let { if (it.isEmpty()) JSONArray() else JSONArray(it) }
        .let { a -> List(a.length()) { a.getJSONObject(it) } }

    @Synchronized
    fun set(context: Context, items: JSONArray) {
        Store.open(context)
        Store.apply("local", mapOf(PLANNED to items.toString()))
        ring(context)
    }

    /** Shows what is due and arms the next. Also after a restart, an update or a changed clock, which all end alarms. */
    @Synchronized
    fun ring(context: Context) {
        Store.open(context)
        val now = System.currentTimeMillis()
        val (due, ahead) = read(PLANNED).partition { it.getLong("at") <= now }
        if (due.isNotEmpty()) {
            val rung = read(RUNG).filter { it.getLong("at") > now - KEPT }.toMutableList()
            val known = rung.mapTo(HashSet()) { it.getString("key") }
            // Too long ago (the phone was off): not told any more.
            val fresh = due.filter { it.getLong("until") > now && known.add(it.getString("key")) }
            rung.addAll(fresh)
            // Written down first: told twice is worse than a popup lost to a crash, and it is still listed.
            Store.apply("local", mapOf(PLANNED to JSONArray(ahead).toString(), RUNG to JSONArray(rung).toString()))
            for (r in fresh) if (!r.isNull("popup")) Notify.show(context, r.getJSONObject("popup"))
            if (fresh.isNotEmpty()) { Log.i("DevFlow", "Reminders told: ${fresh.size}"); Bridge.tellBackground("reminded", JSONObject()) }
        }
        arm(context, ahead.minOfOrNull { it.getLong("at") })
    }

    /** Those DevFlow's list doesn't have yet. */
    @Synchronized
    fun rung() = JSONArray(read(RUNG).filter { !it.optBoolean("listed") })

    @Synchronized
    fun listed(ids: List<String>) {
        val rung = read(RUNG)
        rung.forEach { if (it.getString("id") in ids) it.put("listed", true) }
        Store.apply("local", mapOf(RUNG to JSONArray(rung).toString()))
    }

    private fun arm(context: Context, at: Long?) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val intent = PendingIntent.getBroadcast(context, 0, Intent(context, ReminderReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (at == null) return alarms.cancel(intent)
        if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Reminders.ring(context)
        // Another clock or time zone: the same reminders are at other moments.
        if (intent.action != null) { SyncWorker.now(context); KeepRunning.follow(context) }
    }
}
