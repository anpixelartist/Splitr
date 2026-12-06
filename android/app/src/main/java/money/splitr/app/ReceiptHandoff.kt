package money.splitr.app

import android.util.Base64
import com.google.mlkit.vision.text.Text
import org.json.JSONArray
import org.json.JSONObject

/**
 * What the site gets after a receipt is read here: a compact copy of ML Kit's
 * result, in the address's fragment (after the #). Browsers never send the
 * fragment to a server, so the receipt stays on the phone. The site checks it
 * as untrusted input (src/lib/receipts/appHandoff.ts, which describes the format).
 *
 * Only what the site's parser uses is kept: every line and word with its box,
 * and the characters of words that contain a digit (to tell a rupee sign from
 * a digit).
 */
object ReceiptHandoff {
    const val FORMAT = 1
    /** The site accepts at most 200,000 characters; leave room for the rest of the address */
    private const val MAX_FRAGMENT = 150_000

    fun fragment(text: Text, width: Int, height: Int, shareText: String?, fileName: String?, sharedAt: Long): String? {
        val lines = JSONArray()
        for (block in text.textBlocks) for (line in block.lines) {
            val words = JSONArray()
            for (e in line.elements) {
                val word = JSONArray().put(e.text).put(box(e.boundingBox)).put(pct(e.confidence))
                if (e.text.any { it.isDigit() }) {
                    val symbols = JSONArray()
                    for ((i, s) in e.symbols.withIndex()) {
                        val sym = JSONArray().put(s.text).put(pct(s.confidence))
                        if (i == 0) sym.put(box(s.boundingBox))
                        symbols.put(sym)
                    }
                    word.put(symbols)
                }
                words.put(word)
            }
            lines.put(JSONArray().put(line.text).put(box(line.boundingBox)).put(words))
        }
        if (lines.length() == 0) return null
        val json = JSONObject().put("v", FORMAT).put("w", width).put("h", height).put("s", sharedAt).put("l", lines)
        shareText?.takeIf { it.isNotBlank() }?.let { json.put("t", it.take(1000)) }
        fileName?.takeIf { it.isNotBlank() }?.let { json.put("f", it.take(200)) }
        val encoded = Base64.encodeToString(
            json.toString().toByteArray(Charsets.UTF_8),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING,
        )
        return if (encoded.length <= MAX_FRAGMENT) "r=$encoded" else null
    }

    private fun pct(conf: Float) = Math.round(conf.coerceIn(0f, 1f) * 100)

    private fun box(r: android.graphics.Rect?) =
        JSONArray().put(r?.left ?: 0).put(r?.top ?: 0).put(r?.right ?: 0).put(r?.bottom ?: 0)
}
