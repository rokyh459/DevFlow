package app.devflow.mobile

import android.content.Context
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
        // Open, the background works by itself.
        if (why == "check" && MainActivity.visible) return Result.success()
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
        return if (answer == "" || why == "check") Result.success() else Result.retry()
    }

    companion object {
        private val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        fun plan(context: Context, minutes: Long = 15) {
            WorkManager.getInstance(context).enqueueUniquePeriodicWork("check", ExistingPeriodicWorkPolicy.UPDATE,
                PeriodicWorkRequestBuilder<SyncWorker>(minutes, TimeUnit.MINUTES).setConstraints(online).setInputData(workDataOf("why" to "check")).build())
        }
        /** A look out of turn: the clock changed, or the phone started. */
        fun now(context: Context) {
            WorkManager.getInstance(context).enqueueUniqueWork("now", ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<SyncWorker>().setInputData(workDataOf("why" to "check")).build())
        }
        /** The app was left. */
        fun leave(context: Context) {
            WorkManager.getInstance(context).enqueueUniqueWork("leave", ExistingWorkPolicy.REPLACE,
                OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(online).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).setInputData(workDataOf("why" to "leave")).build())
        }
    }
}
