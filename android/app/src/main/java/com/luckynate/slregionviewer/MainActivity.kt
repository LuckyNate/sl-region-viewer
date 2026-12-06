package com.luckynate.slregionviewer

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import com.luckynate.slregionviewer.net.SimBridge
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * The whole app: one WebView on the viewer, which ships inside the APK.
 *
 * The web app in `public/` is copied into `assets/` at build time and served from
 * the appassets origin, so the viewer opens offline and never depends on a host
 * that might move. Network use is the update check against this repository's
 * latest release, and — when the viewer is asked to join one — the simulator's
 * login and circuit, which live in `net/SimBridge.kt`.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var sim: SimBridge

    private val updateHandler = Handler(Looper.getMainLooper())
    private var checkingUpdates = false
    private var promptedVersion = 0
    private val updateTicker = object : Runnable {
        override fun run() {
            checkUpdates()
            updateHandler.postDelayed(this, 5 * 60 * 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this)
        web.setBackgroundColor(0xFF081013.toInt())
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        // The page recognises this suffix and stops reserving room for browser
        // buttons: inside the app the viewer owns the whole screen.
        web.settings.userAgentString =
            "${web.settings.userAgentString} SLRegionViewer/${BuildConfig.VERSION_CODE}"
        // The viewer's own files never leave the view; anything else is somebody
        // else's page. There is exactly one such link — a grid's sign-up, on the
        // login sheet, because a viewer cannot make an account — and it is opened
        // by the phone's browser, where a half-filled form survives the viewer
        // being backgrounded.
        web.settings.setSupportMultipleWindows(false)
        web.settings.javaScriptCanOpenWindowsAutomatically = true
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?) =
                request?.url?.let { assetLoader.shouldInterceptRequest(it) }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url ?: return false
                if (url.host == "appassets.androidplatform.net") return false
                openExternally(url)
                return true
            }
        }

        // The page and the keyboard.
        //
        // A tap focuses a field by itself, but a WebView that is handed focus
        // from script does not always pass that focus on to the input method: the
        // caret blinks on the code and no keyboard ever appears. The script
        // editor opens careted and ready to type, so it asks for the keyboard
        // through these two calls and gets one.
        web.addJavascriptInterface(
            object {
                @JavascriptInterface
                fun showKeyboard() {
                    runOnUiThread {
                        val imm = getSystemService(InputMethodManager::class.java)
                            ?: return@runOnUiThread
                        web.requestFocus()
                        // One frame later: the focus request has to have reached the
                        // WebView before the input method is asked about it.
                        web.post { imm.showSoftInput(web, InputMethodManager.SHOW_IMPLICIT) }
                    }
                }

                @JavascriptInterface
                fun hideKeyboard() {
                    runOnUiThread {
                        val imm = getSystemService(InputMethodManager::class.java)
                            ?: return@runOnUiThread
                        imm.hideSoftInputFromWindow(web.windowToken, 0)
                    }
                }
            },
            "SLViewer",
        )

        // The simulator's socket and its login, which a web view cannot do for
        // itself. Everything about what the bytes mean lives in the page, in
        // `public/net/`, so this is only transport: open, poll, send, close.
        sim = SimBridge()
        web.addJavascriptInterface(sim, "SLSim")

        setContentView(web)
        // The WebView is the only thing on screen and the only thing that can take
        // focus, so it holds it outright rather than waiting for a first tap.
        web.isFocusable = true
        web.isFocusableInTouchMode = true
        web.requestFocus()
        hideSystemUi()

        if (savedInstanceState == null) {
            web.loadUrl("https://appassets.androidplatform.net/index.html")
        } else {
            web.restoreState(savedInstanceState)
        }
    }

    // The viewer owns every pixel: the WebView is laid out under the status and
    // navigation bars (so no dead strip sits along the bottom edge), and both
    // bars are hidden, coming back only for a swipe and sliding away again.
    private fun hideSystemUi() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            // Draw into the camera cutout too, so nothing black sits at the top.
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemUi()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    /** A page that is not this app's: hand it to whatever opens links on the phone. */
    private fun openExternally(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: Exception) {
            // No browser to hand it to. The sheet is still there, and the address
            // it needs is still the one on screen.
        }
    }

    // -------------------------------------------------------------------------
    // Self update: the latest release of this repository is one APK asset, and
    // its tag is the version code the build was stamped with.
    // -------------------------------------------------------------------------

    private fun checkUpdates() {
        if (checkingUpdates) return
        checkingUpdates = true
        Thread {
            try {
                val connection = URL("https://api.github.com/repos/LuckyNate/sl-region-viewer/releases/latest")
                    .openConnection() as HttpURLConnection
                connection.connectTimeout = 10000
                connection.readTimeout = 10000
                connection.setRequestProperty("Accept", "application/vnd.github+json")
                val json = connection.inputStream.bufferedReader().use { JSONObject(it.readText()) }
                connection.disconnect()
                val available = json.optString("tag_name").removePrefix("v").toIntOrNull() ?: return@Thread
                if (available <= BuildConfig.VERSION_CODE || available <= promptedVersion) return@Thread
                val assets = json.getJSONArray("assets")
                var url: String? = null
                for (i in 0 until assets.length()) {
                    val asset = assets.getJSONObject(i)
                    if (asset.optString("name") == "SLRegionViewer.apk") {
                        url = asset.getString("browser_download_url")
                        break
                    }
                }
                val download = url ?: return@Thread
                runOnUiThread {
                    if (!isFinishing && !isDestroyed && available > promptedVersion) {
                        promptedVersion = available
                        AlertDialog.Builder(this)
                            .setTitle("Viewer update")
                            .setMessage("Version $available is available. Download and install?")
                            .setNegativeButton("Later", null)
                            .setPositiveButton("Update") { _, _ -> downloadUpdate(download) }
                            .show()
                    }
                }
            } catch (_: Exception) {
                // Offline or no published update: carry on.
            } finally {
                runOnUiThread { checkingUpdates = false }
            }
        }.start()
    }

    private fun downloadUpdate(download: String) {
        Thread {
            try {
                val file = File(cacheDir, "updates/SLRegionViewer.apk")
                file.parentFile?.mkdirs()
                val connection = URL(download).openConnection() as HttpURLConnection
                connection.connectTimeout = 15000
                connection.readTimeout = 30000
                connection.instanceFollowRedirects = true
                connection.inputStream.use { input -> file.outputStream().use { output -> input.copyTo(output) } }
                connection.disconnect()
                val uri: Uri = FileProvider.getUriForFile(this, "$packageName.files", file)
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                runOnUiThread { startActivity(intent) }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!isFinishing) AlertDialog.Builder(this)
                        .setMessage("Could not download update: ${e.message}")
                        .setPositiveButton("OK", null).show()
                }
            }
        }.start()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        updateHandler.removeCallbacks(updateTicker)
        updateHandler.post(updateTicker)
    }

    override fun onPause() {
        updateHandler.removeCallbacks(updateTicker)
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        // The socket goes with the view: a circuit nobody is listening to is a
        // body standing still in a region forever.
        sim.close()
        web.destroy()
        super.onDestroy()
    }
}
