package app.devflow.mobile

import android.content.Context
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

/** One run of the background with the app closed, in the time Android gives. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val why = inputData.getString("why") ?: "check"
        val chosen = Checks.of(applicationContext)
        if (why == "check") {
            // Turned off meanwhile; or open, when the background works by itself.
            if (!chosen.on || MainActivity.visible) return Result.success()
            if (chosen.keep) { if (KeepRunning.up) return Result.success(); KeepRunning.follow(applicationContext) }
        }
        val began = System.currentTimeMillis()
        // Android stops a worker after 10 minutes.
        val answer = withTimeoutOrNull(9 * 60_000L) {
            withContext(Dispatchers.Main) {
                suspendCancellableCoroutine<String> { wait ->
                    val run = Background.run(applicationContext, why) { error -> if (wait.isActive) wait.resume(error ?: "") }
                    wait.invokeOnCancellation { android.os.Handler(android.os.Looper.getMainLooper()).post { Background.giveUp(run) } }
                }
            }
        }
        Log.i("DevFlow", "Background run ($why): ${answer?.ifEmpty { "done" } ?: "too slow"}, ${System.currentTimeMillis() - began} ms")
        // The next check comes by itself; what waits to be sent is tried again.
        return if (answer == "" || why != "leave" || !chosen.on) Result.success() else Result.retry()
    }

    companion object {
        /** The network the person allows. Wi-Fi under a VPN is still Wi-Fi. */
        private fun online(chosen: Checks) = Constraints.Builder().run {
            if (chosen.wifi) setRequiredNetworkRequest(NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), NetworkType.CONNECTED)
            else setRequiredNetworkType(NetworkType.CONNECTED)
            build()
        }

        fun plan(context: Context) {
            val work = WorkManager.getInstance(context)
            val chosen = Checks.of(context)
            if (chosen.on) work.enqueueUniquePeriodicWork("check", ExistingPeriodicWorkPolicy.UPDATE,
                PeriodicWorkRequestBuilder<SyncWorker>(if (chosen.keep) 15 else chosen.every, TimeUnit.MINUTES).setConstraints(online(chosen)).setInputData(workDataOf("why" to "check")).build())
            else work.cancelUniqueWork("check")
            // Reminders are planned 7 days ahead, so they need this even when nothing else may run. It uses no network.
            work.enqueueUniquePeriodicWork("plan", ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<SyncWorker>(1, TimeUnit.DAYS).setInitialDelay(1, TimeUnit.DAYS).setInputData(workDataOf("why" to "plan")).build())
        }
        /** Reminders planned out of turn: the clock changed, or the phone started. */
        fun now(context: Context) {
            WorkManager.getInstance(context).enqueueUniqueWork("now", ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<SyncWorker>().setInputData(workDataOf("why" to "plan")).build())
        }
        /** The app was left. With the background off, what waits is sent now or when the app is opened again. */
        fun leave(context: Context) {
            val chosen = Checks.of(context)
            WorkManager.getInstance(context).enqueueUniqueWork("leave", ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(if (chosen.on) online(chosen) else Constraints.NONE).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).setInputData(workDataOf("why" to "leave")).build())
        }
    }
}
