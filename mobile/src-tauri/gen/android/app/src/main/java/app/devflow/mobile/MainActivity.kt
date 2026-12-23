package app.devflow.mobile

import android.Manifest
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.lang.ref.WeakReference

class MainActivity : TauriActivity() {
    companion object {
        /** The app is on the screen. */
        @Volatile var visible = false
            private set
        private var shown: WeakReference<MainActivity>? = null

        /** The page's colour behind the status and navigation bars, and icons on them that show on it. */
        fun colourBars(c: JSONObject) {
            val window = shown?.get()?.window ?: return
            window.decorView.setBackgroundColor(Color.rgb(c.getInt("r"), c.getInt("g"), c.getInt("b")))
            WindowCompat.getInsetsController(window, window.decorView).run {
                isAppearanceLightStatusBars = !c.getBoolean("dark")
                isAppearanceLightNavigationBars = !c.getBoolean("dark")
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        shown = WeakReference(this)
        // The page keeps clear of the status bar, the navigation bar, a notch and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { v, insets ->
            val i = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }
        SyncWorker.plan(this)
        if (savedInstanceState == null) tapped(intent)
        if (Build.VERSION.SDK_INT >= 33 && !Notify.allowed(this)) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) {}
    }

    /** Before wry loads the page, so the page finds the bridge from its first line. */
    override fun onWebViewCreate(webView: WebView) {
        Bridge.attach(webView, isBackground = false)
        page = webView
        onBackPressedDispatcher.addCallback(this, back)
    }

    private var page: WebView? = null
    /** Back closes what lies over the page (devflowBack in mobile/web/main.ts), then goes a page back, then leaves the app as the Home button does. */
    private val back = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            val view = page ?: return finish()
            view.evaluateJavascript("!!window.devflowBack && devflowBack()") {
                if (it != "true") moveTaskToBack(true)
            }
        }
    }
    /** Tauri has a Back of its own, on once there is a page to go back to. The one added last is asked first. */
    override fun onWebViewHistoryChanged(webView: WebView) {
        super.onWebViewHistoryChanged(webView)
        back.remove()
        onBackPressedDispatcher.addCallback(this, back)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        tapped(intent)
    }
    private fun tapped(intent: Intent) {
        // Opened again from the recent apps, Android sends the old tap along.
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        intent.getStringExtra(Notify.PAGE)?.let { return Bridge.openPage(it) }
        val id = intent.getStringExtra(Notify.ID) ?: return
        val button = intent.getIntExtra(Notify.BUTTON, -1)
        Background.notification(this, id, if (button < 0) "open" else button)
    }

    override fun onStart() {
        super.onStart()
        visible = true
        Background.run(this, "open")
    }
    override fun onStop() {
        super.onStop()
        visible = false
        SyncWorker.leave(this)
        Background.restIfIdle()
    }
    override fun onDestroy() {
        super.onDestroy()
        Bridge.pageGone()
    }
}
