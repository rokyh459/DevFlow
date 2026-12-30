package app.devflow.mobile

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import org.json.JSONObject

/**
 * What the person chose for DevFlow with the app closed (Settings, On this phone). Reminders don't depend on it: they are
 * Android's alarms (Reminders.kt), and are planned again once a day whatever is chosen here.
 */
class Checks private constructor(private val chosen: JSONObject) {
    val on get() = chosen.getBoolean("on")
    /** Minutes between two checks. */
    val every get() = chosen.getLong("every")
    /** Every 5 minutes instead, by a service with a notification that stays (KeepRunning.kt). */
    val keep get() = on && chosen.getBoolean("keep")
    val wifi get() = chosen.getBoolean("wifi")
    fun json() = JSONObject(chosen.toString())

    /** There is a network now, of the kind the person allows. */
    fun mayUseNetwork(context: Context): Boolean {
        val net = context.getSystemService(ConnectivityManager::class.java)
        val has = net.getNetworkCapabilities(net.activeNetwork) ?: return false
        return has.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && (!wifi || has.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))
    }

    companion object {
        private const val KEY = "android:checks"
        private val EVERY = listOf(15L, 30L, 60L, 180L, 360L)

        fun of(context: Context): Checks {
            Store.open(context)
            val saved = Store.get("local", listOf(KEY)).optString(KEY).let { if (it.isEmpty()) JSONObject() else JSONObject(it) }
            return Checks(JSONObject().put("on", saved.optBoolean("on", true)).put("every", saved.optLong("every", 15).let { if (it in EVERY) it else 15 })
                .put("keep", saved.optBoolean("keep", false)).put("wifi", saved.optBoolean("wifi", false)))
        }
        fun set(context: Context, chosen: JSONObject): JSONObject {
            Store.open(context)
            Store.apply("local", mapOf(KEY to chosen.toString()))
            follow(context)
            return of(context).json()
        }
        /** Android's side of it: after a choice, and when the app or the phone starts. */
        fun follow(context: Context) {
            SyncWorker.plan(context)
            KeepRunning.follow(context)
        }
    }
}
