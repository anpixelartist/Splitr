package money.splitr.probe

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.widget.ScrollView
import android.widget.TextView
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Spike: what does each UPI app's "Share receipt" actually send?
 * Records the intent (action, MIME type, every extra, calling app) and copies any attached
 * file (image/PDF) into files/probe/shares/. Shows a summary on screen. No permissions needed.
 */
class ShareReceiverActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val stamp = SimpleDateFormat("yyyy-MM-dd'T'HH-mm-ss", Locale.US).format(Date())
        val from = referrer?.toString() ?: callingPackage ?: "unknown"
        val dir = File(Store.dir(this), "shares").apply { mkdirs() }
        val report = StringBuilder()
        report.appendLine("time: $stamp")
        report.appendLine("from (referrer): $from")
        report.appendLine("action: ${intent.action}")
        report.appendLine("type: ${intent.type}")
        report.appendLine("clipData items: ${intent.clipData?.itemCount ?: 0}")
        intent.extras?.let { ex ->
            for (key in ex.keySet()) {
                @Suppress("DEPRECATION") val v = ex.get(key)
                report.appendLine("extra $key = ${describe(v)}")
            }
        }
        val uris = mutableListOf<Uri>()
        if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)?.let { uris += it }
            intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)?.let { uris += it }
        } else {
            @Suppress("DEPRECATION") (intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris += it }
            @Suppress("DEPRECATION") intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris += it }
        }
        intent.clipData?.let { c -> for (i in 0 until c.itemCount) c.getItemAt(i).uri?.let { if (it !in uris) uris += it } }
        uris.forEachIndexed { i, uri ->
            val mime = contentResolver.getType(uri)
            val name = displayName(uri) ?: "file$i"
            val ext = when {
                mime?.contains("png") == true -> "png"; mime?.contains("jpeg") == true || mime?.contains("jpg") == true -> "jpg"
                mime?.contains("pdf") == true -> "pdf"; mime?.startsWith("text") == true -> "txt"; else -> "bin"
            }
            val out = File(dir, "${stamp}_$i.$ext")
            val bytes = runCatching { contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
            if (bytes != null) out.writeBytes(bytes)
            report.appendLine("stream[$i]: mime=$mime name=$name bytes=${bytes?.size ?: "unreadable"} saved=${if (bytes != null) out.name else "-"}")
        }
        File(dir, "${stamp}_intent.txt").writeText(report.toString())
        setContentView(ScrollView(this).apply {
            addView(TextView(this@ShareReceiverActivity).apply {
                setPadding(40, 80, 40, 40); textSize = 13f; setTextIsSelectable(true)
                text = "Saved. Go back and share from the next app.\n\n$report"
            })
        })
    }

    private fun describe(v: Any?): String = when (v) {
        null -> "null"
        is CharSequence -> "\"$v\""
        is Array<*> -> v.joinToString(prefix = "[", postfix = "]") { describe(it) }
        is Collection<*> -> v.joinToString(prefix = "[", postfix = "]") { describe(it) }
        else -> "${v.javaClass.simpleName}:$v"
    }

    private fun displayName(uri: Uri): String? = runCatching {
        contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }
    }.getOrNull()
}
