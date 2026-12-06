package money.splitr.app

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.view.Gravity
import android.widget.TextView
import com.google.android.gms.tasks.Tasks
import com.google.androidbrowserhelper.trusted.LauncherActivity
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * A receipt image shared from a UPI app. It is read here with ML Kit, on the
 * phone, and the site is opened at /share with the result in the address's
 * fragment (ReceiptHandoff). The image is never uploaded and the site doesn't
 * need it.
 *
 * Anything that goes wrong (not an image, too big, ML Kit unavailable, nothing
 * read) hands the share to the site's own share target instead, which reads the
 * image with Tesseract.js. That is also what apps without this screen did.
 */
class ShareReceiptActivity : Activity() {

    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val label = TextView(this).apply {
            setText(R.string.reading_receipt)
            textSize = 16f
            gravity = Gravity.CENTER
            setTextColor(android.graphics.Color.WHITE)
        }
        setContentView(label)

        val share = intent
        val uri = if (share?.action == Intent.ACTION_SEND) streamOf(share) else null
        if (uri == null) { fallBack(); return }
        io.execute {
            val url = runCatching { read(uri, share) }
                .onFailure { e ->
                    if (debuggable()) android.util.Log.d("SplitrHandoff", "fell back: $e")
                    // The reader comes from Play services: ask for it now, so the next share can use it
                    requestReader()
                }
                .getOrNull()
            main.post { if (url != null) open(url) else fallBack() }
        }
    }

    override fun onDestroy() {
        io.shutdownNow()
        super.onDestroy()
    }

    /** The shared image: the stream extra, or what the sender put in the clip or data (all are granted to this app) */
    private fun streamOf(share: Intent): Uri? =
        (if (Build.VERSION.SDK_INT >= 33) share.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else @Suppress("DEPRECATION") share.getParcelableExtra(Intent.EXTRA_STREAM))
            ?: share.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
            ?: share.data

    private fun debuggable() = applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0

    /** Asks Play services to download the text reader if it hasn't yet (installs outside the Play Store, first run offline) */
    private fun requestReader() {
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        com.google.android.gms.common.moduleinstall.ModuleInstall.getClient(applicationContext)
            .installModules(com.google.android.gms.common.moduleinstall.ModuleInstallRequest.newBuilder().addApi(recognizer).build())
            .addOnCompleteListener { recognizer.close() }
    }

    /** The site address with the receipt read from [uri], or null if it can't be read */
    private fun read(uri: Uri, share: Intent): String? {
        val bytes = contentResolver.openInputStream(uri)?.use { readCapped(it) } ?: return null
        val bitmap = decode(bytes) ?: return null
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        try {
            val text = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), 30, TimeUnit.SECONDS)
            val fragment = ReceiptHandoff.fragment(
                text, bitmap.width, bitmap.height,
                share.getStringExtra(Intent.EXTRA_TEXT) ?: share.getStringExtra(Intent.EXTRA_SUBJECT),
                fileName(uri), System.currentTimeMillis(),
            ) ?: return null
            return "https://${getString(R.string.host_name)}/share?source=android-app&from=app#$fragment"
        } finally {
            recognizer.close()
        }
    }

    private fun readCapped(input: java.io.InputStream): ByteArray? {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n)
            if (out.size() > MAX_BYTES) return null // the site drops shares over 10 MB too
        }
        return out.toByteArray()
    }

    /** At most MAX_SIDE on the long side: a long screenshot still reads, without running out of memory */
    private fun decode(bytes: ByteArray): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sample > MAX_SIDE) sample *= 2
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }

    private fun fileName(uri: Uri): String? = runCatching {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
    }.getOrNull()

    /** Opens the site (Splitr's Trusted Web Activity) at the address */
    private fun open(url: String) {
        // Test builds only: lets the hand-off be checked against the site's parser
        if (debuggable()) {
            // logcat cuts lines at about 4 KB
            url.chunked(3000).forEachIndexed { i, part -> android.util.Log.d("SplitrHandoff", "url$i=$part") }
            android.util.Log.d("SplitrHandoff", "urlend")
        }
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).setClass(this, LauncherActivity::class.java))
        finish()
    }

    /** The old way: the site's share target gets the share as it came */
    private fun fallBack() {
        runCatching {
            startActivity(
                Intent(intent).setClass(this, LauncherActivity::class.java)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
            )
        }.onFailure {
            // The sender's grant didn't cover the file: open the site, which says there's nothing to add
            startActivity(Intent(this, LauncherActivity::class.java))
        }
        finish()
    }

    private companion object {
        const val MAX_BYTES = 10 * 1024 * 1024
        const val MAX_SIDE = 6000
    }
}
