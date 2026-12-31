package app.devflow.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * What DevFlow's two web views ask of the phone (mobile/web/native.ts is the other end). Only this app's own origin gets
 * it, and only the top page: a doc shown in a frame can't reach it.
 */
object Bridge {
    const val ORIGIN = "https://tauri.localhost"
    private val main = Handler(Looper.getMainLooper())
    /** Files and the network; one at a time, so changes to the storage keep their order. */
    private val work = Executors.newSingleThreadExecutor()
    private val net = Executors.newCachedThreadPool()
    private var page: JavaScriptReplyProxy? = null
    private var background: JavaScriptReplyProxy? = null
    /** Where the page goes once it is there, for a notification tapped with the app closed. */
    private var pendingPage: String? = null

    @SuppressLint("RequiresFeature")
    fun attach(view: WebView, isBackground: Boolean) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Log.e("DevFlow", "This phone's WebView is too old: update Android System WebView.")
            return
        }
        val app = view.context.applicationContext
        Store.open(app)
        WebViewCompat.addWebMessageListener(view, "DevFlowNative", setOf(ORIGIN)) { _, message, _, isMainFrame, reply ->
            val text = message.data
            if (isMainFrame && text != null) hear(app, JSONObject(text), reply, isBackground)
        }
    }

    private fun hear(app: Context, m: JSONObject, reply: JavaScriptReplyProxy, isBackground: Boolean) {
        val id = m.getInt("id")
        val args = m.getJSONObject("args")
        val answer = { result: Any? -> main.post { send(reply, JSONObject().put("id", id).put("result", result ?: JSONObject.NULL)) } }
        val fail = { e: Exception -> main.post { send(reply, JSONObject().put("id", id).put("error", e.message ?: e.toString())) } }
        val on = { pool: java.util.concurrent.Executor, fn: () -> Any? -> pool.execute { try { answer(fn()) } catch (e: Exception) { fail(e) } } }
        when (val command = m.getString("command")) {
            "hello" -> {
                if (isBackground) background = reply else page = reply
                answer(null)
                if (!isBackground) pendingPage?.let { pendingPage = null; openPage(it) }
            }
            "background_up" -> { answer(null); Background.up() }
            "run_done" -> { answer(null); Background.done(args.getInt("run"), if (args.isNull("error")) null else args.getString("error")) }
            "storage_get" -> on(work) { Store.get(args.getString("area"), args.strings("keys")) }
            "storage_set" -> on(work) { val items = args.getJSONObject("items"); change(args, items.keys().asSequence().associateWith { items.getString(it) }) }
            "storage_remove" -> on(work) { change(args, args.strings("keys")!!.associateWith { null }) }
            "storage_clear" -> on(work) { change(args, Store.keys(args.getString("area")).associateWith { null }) }
            "notify" -> on(work) { Notify.show(app, args) }
            "notify_clear" -> on(work) { Notify.clear(app, args.getString("id")) }
            "reminders_set" -> on(work) { Reminders.set(app, args.getJSONArray("items")) }
            "reminders_rung" -> on(work) { Reminders.rung() }
            "reminders_listed" -> on(work) { Reminders.listed(args.strings("ids")!!) }
            "phone_state" -> on(work) { Phone.state(app) }
            "phone_checks" -> on(work) { Checks.set(app, args.getJSONObject("checks")) }
            "phone_ask" -> { Phone.ask(app, args.getString("what")); answer(null) }
            "google_token" -> main.post { try { Google.token(app, args, { answer(it) }, { fail(it) }) } catch (e: Exception) { fail(e) } }
            "bars" -> { MainActivity.colourBars(args); answer(null) }
            "open_page" -> { openApp(app); openPage(args.getString("hash")); answer(null) }
            "open_url" -> on(work) { openUrl(app, args.getString("url")) }
            "sign_in_request" -> on(net) { signInRequest(args.getString("url"), args.getString("body")) }
            "log" -> { Log.println(if (args.getString("level") == "warn") Log.WARN else Log.ERROR, if (isBackground) "DevFlowBackground" else "DevFlowPage", args.getString("message")); answer(null) }
            else -> fail(IllegalArgumentException("The phone doesn't know $command."))
        }
    }

    private fun send(to: JavaScriptReplyProxy?, m: JSONObject) {
        // A web view put away meanwhile hears nothing.
        try { to?.postMessage(m.toString()) } catch (e: Exception) { Log.w("DevFlow", "Not told: ${e.message}") }
    }
    private fun event(name: String, data: JSONObject) = JSONObject().put("event", name).put("data", data)
    fun tellBackground(name: String, data: JSONObject) { main.post { send(background, event(name, data)) } }

    private fun change(args: JSONObject, items: Map<String, String?>) {
        val area = args.getString("area")
        val changes = Store.apply(area, items)
        if (changes.length() == 0) return
        val told = event("storage-changed", JSONObject().put("area", area).put("changes", changes))
        main.post { send(page, told); send(background, told) }
    }

    fun pageGone() { page = null }
    fun backgroundGone() { background = null }

    fun openPage(hash: String) {
        if (page == null) pendingPage = hash else send(page, event("open-page", JSONObject().put("hash", hash)))
    }
    private fun openApp(app: Context) {
        if (MainActivity.visible) return
        app.startActivity(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
    private fun openUrl(app: Context, url: String) {
        val uri = Uri.parse(url)
        require(uri.scheme in listOf("https", "http", "mailto")) { "DevFlow doesn't open ${uri.scheme} links." }
        app.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** github.com's sign-in answers no web page from elsewhere, so it is asked from here. Nothing else is. */
    private fun signInRequest(url: String, body: String): JSONObject {
        require(url.startsWith("https://github.com/login/")) { "Only GitHub's sign-in is asked this way." }
        val c = URL(url).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"; c.doOutput = true; c.connectTimeout = 15_000; c.readTimeout = 30_000
            c.setRequestProperty("Accept", "application/json"); c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
            val status = c.responseCode
            val text = (if (status < 400) c.inputStream else c.errorStream)?.use { String(it.readBytes()) } ?: ""
            return JSONObject().put("status", status).put("body", text)
        } finally { c.disconnect() }
    }

    private fun JSONObject.strings(name: String): List<String>? = if (isNull(name)) null else getJSONArray(name).let { a: JSONArray -> List(a.length()) { a.getString(it) } }
}
