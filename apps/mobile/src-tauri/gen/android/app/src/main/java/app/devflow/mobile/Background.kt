package app.devflow.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.MimeTypeMap
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException

/**
 * The hidden web view that plays the extension's service worker (mobile/web/background.ts). It belongs to the app, not
 * to a screen, so it also works with the app closed: it lives while the app is open and for each run. Main thread only.
 */
object Background {
    private const val PAGE = "${Bridge.ORIGIN}/background.html"
    private class Run(val why: String, val done: (String?) -> Unit)

    private val main = Handler(Looper.getMainLooper())
    private var view: WebView? = null
    private var isUp = false
    private var last = 0
    private val runs = LinkedHashMap<Int, Run>()
    private val events = ArrayList<JSONObject>()

    /** Asks the background for a piece of work; `done` gets null, or what went wrong. */
    fun run(context: Context, why: String, done: (String?) -> Unit = {}): Int {
        val id = ++last
        runs[id] = Run(why, done)
        start(context)
        if (isUp) tell(id)
        return id
    }
    private fun tell(id: Int) = Bridge.tellBackground("run", JSONObject().put("run", id).put("why", runs.getValue(id).why))

    /** A tapped notification or one of its buttons, kept until the background listens. */
    fun notification(context: Context, id: String, action: Any) {
        val data = JSONObject().put("id", id).put("action", action)
        start(context)
        if (isUp) Bridge.tellBackground("notification", data) else events.add(data)
    }

    fun up() {
        isUp = true
        events.forEach { Bridge.tellBackground("notification", it) }
        events.clear()
        runs.keys.toList().forEach { tell(it) }
    }
    fun done(id: Int, error: String?) {
        runs.remove(id)?.done?.invoke(error)
        restIfIdle()
    }
    /** Took too long, or Android wants the time back. */
    fun giveUp(id: Int) { runs.remove(id); restIfIdle() }

    /** Put away once nothing needs it. A moment later, so what a run left on its way still arrives. */
    fun restIfIdle() {
        main.removeCallbacks(rest)
        main.postDelayed(rest, 5_000)
    }
    private val rest = Runnable { if (!MainActivity.visible && runs.isEmpty()) stop() }

    private fun stop() {
        view?.destroy()
        view = null
        isUp = false
        Bridge.backgroundGone()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun start(context: Context) {
        if (view != null) return
        val app = context.applicationContext
        if (app.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        view = WebView(app).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient = Files(app)
            Bridge.attach(this, isBackground = true)
            loadUrl(PAGE)
        }
    }

    /** The web files, from the APK: Tauri, which serves them to the page, only runs with the app open. */
    private class Files(private val app: Context) : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url
            if ("${url.scheme}://${url.host}" != Bridge.ORIGIN) return null
            val path = (url.path ?: "/").trimStart('/')
            return try {
                val file = app.assets.open(path)
                val type = when (val end = path.substringAfterLast('.')) {
                    "js", "mjs" -> "text/javascript"
                    "wasm" -> "application/wasm"
                    else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(end) ?: "application/octet-stream"
                }
                WebResourceResponse(type, if (type.startsWith("text/")) "utf-8" else null, file)
            } catch (e: IOException) {
                WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            }
        }
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
        /** Android took its process: what it was asked is over, and the next run makes a new one. */
        override fun onRenderProcessGone(gone: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.w("DevFlow", "The background's process is gone (crashed: ${detail.didCrash()})")
            val lost = runs.values.toList()
            runs.clear()
            stop()
            lost.forEach { it.done("The background stopped.") }
            return true
        }
    }
}
