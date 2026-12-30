package app.devflow.mobile

import android.Manifest
import android.content.Intent
import android.content.IntentSender
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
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

        private var answered: ((Int, Intent?) -> Unit)? = null
        /** A screen of Google's over the app, and what it ended with. */
        fun forResult(screen: IntentSender, done: (Int, Intent?) -> Unit) {
            val activity = shown?.get()?.takeIf { visible } ?: throw IllegalStateException("Open DevFlow to sign in to Google.")
            answered = done
            activity.screens.launch(IntentSenderRequest.Builder(screen).build())
        }

        /** The page's colours behind the status bar (its dark top) and the navigation bar, and icons on them that show on each. */
        fun colourBars(c: JSONObject) {
            val window = shown?.get()?.window ?: return
            val top = c.getJSONObject("top"); val bottom = c.getJSONObject("bottom")
            fun rgb(o: JSONObject) = Color.rgb(o.getInt("r"), o.getInt("g"), o.getInt("b"))
            window.decorView.background = Halves(rgb(top), rgb(bottom))
            WindowCompat.getInsetsController(window, window.decorView).run {
                isAppearanceLightStatusBars = !top.getBoolean("dark")
                isAppearanceLightNavigationBars = !bottom.getBoolean("dark")
            }
        }

        /** One colour over the other. The page covers where they meet. */
        private class Halves(private val top: Int, private val bottom: Int) : Drawable() {
            private val paint = Paint()
            override fun draw(canvas: Canvas) {
                val b = bounds; val middle = b.exactCenterY()
                canvas.drawRect(b.left.toFloat(), b.top.toFloat(), b.right.toFloat(), middle, paint.apply { color = top })
                canvas.drawRect(b.left.toFloat(), middle, b.right.toFloat(), b.bottom.toFloat(), paint.apply { color = bottom })
            }
            override fun setAlpha(alpha: Int) {}
            override fun setColorFilter(filter: ColorFilter?) {}
            @Deprecated("Android asks for it still") override fun getOpacity() = PixelFormat.OPAQUE
        }
    }

    private val screens = registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { r ->
        answered.also { answered = null }?.invoke(r.resultCode, r.data)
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
        Checks.follow(this)
        if (savedInstanceState == null) tapped(intent)
        if (Build.VERSION.SDK_INT >= 33 && !Notify.allowed(this)) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) {}
    }

    /** Before wry loads the page, so the page finds the bridge from its first line. */
    override fun onWebViewCreate(webView: WebView) {
        Bridge.attach(webView, isBackground = false)
        // White until the page is painted otherwise: a flash between Android's start screen and the page's.
        webView.setBackgroundColor(getColor(R.color.hero))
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
