package nl.quizavond.tv

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * Thin TV client: a full-screen WebView showing the hosted TV screen (BuildConfig.GAME_URL + "/tv").
 * The game server runs on the cluster; phones join in their browser via the QR code.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private val handler = Handler(Looper.getMainLooper())
    private var showingError = false
    private val tvUrl get() = BuildConfig.GAME_URL.trimEnd('/') + "/tv?app=1"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#120b2e"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            isFocusable = true
            isFocusableInTouchMode = true
            @Suppress("DEPRECATION")
            systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            webViewClient = object : WebViewClient() {
                override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                    if (request.isForMainFrame) showOffline()
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = false
            }
        }
        setContentView(webView)
        webView.loadUrl(tvUrl)
        webView.requestFocus()
    }

    private fun showOffline() {
        showingError = true
        val html = """
            <html><body style="margin:0;background:#120b2e;color:#fff;font-family:sans-serif;display:flex;
              align-items:center;justify-content:center;height:100vh;text-align:center">
              <div><div style="font-size:42px;font-weight:900">Quizavond is niet bereikbaar</div>
              <div style="font-size:22px;color:#b9b0e0;margin-top:16px">Controleer de internetverbinding van de tv.
              We proberen het automatisch opnieuw… (OK = nu opnieuw)</div></div></body></html>
        """.trimIndent()
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
        handler.removeCallbacksAndMessages(null)
        handler.postDelayed({ retry() }, 10_000)
    }

    private fun retry() {
        handler.removeCallbacksAndMessages(null)
        showingError = false
        webView.loadUrl(tvUrl)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (showingError && event.action == KeyEvent.ACTION_UP &&
            (event.keyCode == KeyEvent.KEYCODE_DPAD_CENTER || event.keyCode == KeyEvent.KEYCODE_ENTER)
        ) {
            retry()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (showingError) { finish(); return }
        // Let the game decide: during a game Back asks for confirmation, in the lobby it exits.
        webView.evaluateJavascript("window.tvBack ? window.tvBack() : false") { result ->
            if (result?.contains("true") != true) finish()
        }
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        webView.destroy()
        super.onDestroy()
    }
}
