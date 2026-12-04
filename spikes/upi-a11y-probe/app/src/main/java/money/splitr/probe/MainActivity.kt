package money.splitr.probe

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/** Plain-View screen: turn the service on, arm a capture, see results, share them. */
class MainActivity : Activity() {
    private lateinit var status: TextView
    private lateinit var output: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (16 * resources.displayMetrics.density).toInt()
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(pad, pad * 2, pad, pad) }
        fun button(label: String, onClick: () -> Unit) =
            col.addView(Button(this).apply { text = label; isAllCaps = false; setOnClickListener { onClick() } }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))

        status = TextView(this).apply { textSize = 15f }
        col.addView(status)
        button("1. Open Accessibility settings (turn on \"Splitr UPI Probe\")") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        button("Capture the next UPI screen I open") {
            Store.setArmed(this, true)
            Toast.makeText(this, "Armed: open a UPI app screen now", Toast.LENGTH_SHORT).show()
            refresh()
        }
        button("Refresh") { refresh() }
        button("Share results (summary + all dumps)") { share() }
        button("Clear everything") { Store.clear(this); refresh() }
        output = TextView(this).apply { textSize = 12f; setTextIsSelectable(true); typeface = android.graphics.Typeface.MONOSPACE }
        col.addView(output)
        setContentView(ScrollView(this).apply { addView(col) })
    }

    override fun onResume() { super.onResume(); refresh() }

    private fun serviceOn(): Boolean {
        val enabled = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        return enabled.contains("$packageName/")
    }

    private fun dumps() = Store.dumpsDir(this).listFiles()?.sortedByDescending { it.name } ?: emptyList()

    private fun refresh() {
        status.text = buildString {
            appendLine("Service: ${if (serviceOn()) "ON" else "OFF"}${if (Store.isArmed(this@MainActivity)) "   (capture armed)" else ""}")
            appendLine("Test: pay ₹1 in PhonePe, Paytm, BHIM, super.money; stay on the success page 3 s.")
            appendLine()
            appendLine(Store.summary(this@MainActivity))
            appendLine()
            append("Dumps: ${dumps().size}")
        }
        output.text = dumps().firstOrNull()?.let { "Latest: ${it.name}\n\n${it.readText()}" } ?: ""
    }

    private fun share() {
        val text = buildString {
            appendLine("== Summary ==")
            appendLine(Store.summary(this@MainActivity))
            dumps().forEach { appendLine("\n== ${it.name} =="); append(it.readText()) }
        }
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"; putExtra(Intent.EXTRA_TEXT, text)
        }, "Share probe results"))
    }
}
