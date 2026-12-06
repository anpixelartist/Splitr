package money.splitr.app

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import java.util.concurrent.Executors

/**
 * Pay a group member: saves the payment QR to Photos › Splitr, then lists the
 * UPI apps on this phone. The chosen app opens on its home screen; the person
 * taps Scan, picks the QR from the gallery, checks the name and enters their PIN.
 *
 * NPCI doesn't let another app open a person-to-person payment, so the payment
 * details never go to the UPI app: only the QR in Photos carries them.
 *
 * Reached as splitr-pay://pay?upi=<upi://pay link> from the site's pay sheet.
 * Any web page could send that link, so every field is checked and the QR is
 * made from the checked values only, and the sheet shows who is being paid.
 */
class PayActivity : Activity() {

    private data class Payment(val upiId: String, val name: String, val amount: String, val note: String) {
        fun link(): String = Uri.Builder().scheme("upi").authority("pay")
            .appendQueryParameter("pa", upiId)
            .appendQueryParameter("pn", name)
            .appendQueryParameter("am", amount)
            .appendQueryParameter("cu", "INR")
            .appendQueryParameter("tn", note)
            .build().toString()
    }

    private data class UpiApp(val pkg: String, val label: String, val icon: android.graphics.drawable.Drawable)

    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val night get() = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    private val fg get() = if (night) Color.WHITE else Color.parseColor("#111111")
    private val muted get() = if (night) Color.parseColor("#A1A1AA") else Color.parseColor("#6B7280")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val payment = parse(intent?.data)
        if (payment == null) { finish(); return }

        val status = text("Saving the QR…", 14f, muted)
        val apps = installedUpiApps()
        setContentView(sheet(payment, status, apps))

        io.execute {
            val saved = runCatching { saveQr(payment) }.isSuccess
            main.post {
                status.text = if (saved) "QR saved to Photos › Splitr" else "Couldn’t save the QR. Go back and use Save QR instead."
                status.setTextColor(if (saved) Color.parseColor("#16A34A") else Color.parseColor("#DC2626"))
            }
        }
    }

    // A new payment while this one is showing: show the new one, never the old
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        recreate()
    }

    override fun onDestroy() { io.shutdown(); super.onDestroy() }

    // ── Checking what the page sent ─────────────────────────────────────────

    private fun parse(data: Uri?): Payment? {
        val upi = data?.getQueryParameter("upi")?.let(Uri::parse) ?: return null
        if (upi.scheme != "upi" || upi.host != "pay") return null
        val pa = upi.getQueryParameter("pa")?.trim()?.lowercase() ?: return null
        if (!Regex("^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,32}$").matches(pa)) return null
        val am = upi.getQueryParameter("am") ?: return null
        if (!Regex("^\\d{1,6}\\.\\d{2}$").matches(am)) return null
        val value = am.toDouble()
        if (value <= 0.0 || value > 100000.0) return null
        if ((upi.getQueryParameter("cu") ?: "INR") != "INR") return null
        val clean = { s: String? -> (s ?: "").replace(Regex("[^\\p{L}\\p{N} .,'-]"), "").trim().take(50) }
        val pn = clean(upi.getQueryParameter("pn")).ifEmpty { return null }
        return Payment(pa, pn, am, clean(upi.getQueryParameter("tn")))
    }

    // ── The UPI apps on this phone ──────────────────────────────────────────

    @Suppress("DEPRECATION") // the flags overload is API 33+; this one works on all
    private fun installedUpiApps(): List<UpiApp> {
        val pm = packageManager
        return pm.queryIntentActivities(Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay")), PackageManager.MATCH_DEFAULT_ONLY)
            .map { it.activityInfo.packageName }
            .distinct()
            .filter { it != packageName && pm.getLaunchIntentForPackage(it) != null }
            .map { pkg ->
                val info = pm.getApplicationInfo(pkg, 0)
                UpiApp(pkg, pm.getApplicationLabel(info).toString(), pm.getApplicationIcon(info))
            }
            .sortedBy { it.label.lowercase() }
    }

    private fun open(app: UpiApp) {
        // On its home screen, with nothing filled in
        packageManager.getLaunchIntentForPackage(app.pkg)?.let {
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(it)
        }
        finish()
    }

    // ── The QR in Photos ────────────────────────────────────────────────────

    private fun qrBitmap(p: Payment): Bitmap {
        val matrix = QRCodeWriter().encode(
            p.link(), BarcodeFormat.QR_CODE, 0, 0,
            mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 4),
        )
        val scale = 10
        val side = matrix.width * scale
        val caption = 64
        val bmp = Bitmap.createBitmap(side, side + caption, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(Color.WHITE)
        val dark = Paint().apply { color = Color.BLACK }
        for (y in 0 until matrix.height) for (x in 0 until matrix.width) {
            if (matrix[x, y]) c.drawRect((x * scale).toFloat(), (y * scale).toFloat(), ((x + 1) * scale).toFloat(), ((y + 1) * scale).toFloat(), dark)
        }
        val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.BLACK; textSize = 28f; textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        c.drawText("Pay ${p.name} ₹${p.amount}".take(40), side / 2f, side + 40f, label)
        return bmp
    }

    /** Replaces the last Splitr QR, so Photos never fills up with old ones */
    private fun saveQr(p: Payment) {
        val images = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val folder = "Pictures/Splitr/"
        contentResolver.query(
            images, arrayOf(MediaStore.Images.Media._ID),
            "${MediaStore.MediaColumns.RELATIVE_PATH} = ? AND ${MediaStore.MediaColumns.OWNER_PACKAGE_NAME} = ?",
            arrayOf(folder, packageName), null,
        )?.use { cur ->
            while (cur.moveToNext()) {
                // Ours to delete; a QR saved before a reinstall isn't, and stays
                runCatching { contentResolver.delete(Uri.withAppendedPath(images, cur.getLong(0).toString()), null, null) }
            }
        }
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "splitr-pay-${p.name.lowercase().replace(Regex("[^a-z0-9]+"), "-")}.png")
            put(MediaStore.MediaColumns.MIME_TYPE, "image/png")
            put(MediaStore.MediaColumns.RELATIVE_PATH, folder)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(images, values) ?: error("No place to save")
        contentResolver.openOutputStream(uri)?.use { qrBitmap(p).compress(Bitmap.CompressFormat.PNG, 100, it) } ?: error("Can't write")
        contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    }

    // ── The sheet ───────────────────────────────────────────────────────────

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun text(s: String, size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        text = s; textSize = size; setTextColor(color)
        if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }

    private fun sheet(p: Payment, status: TextView, apps: List<UpiApp>): View {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(16))
            background = GradientDrawable().apply {
                setColor(if (night) Color.parseColor("#1C1C1E") else Color.WHITE)
                cornerRadii = FloatArray(8) { i -> if (i < 4) dp(24).toFloat() else 0f }
            }
            isClickable = true // taps on the sheet don't close it
        }
        card.addView(text("Pay ${p.name} ₹${p.amount}", 20f, fg, bold = true))
        val masked = p.upiId.substringBefore('@').take(2) + "•••@" + p.upiId.substringAfter('@')
        card.addView(text("To $masked", 14f, muted).apply { setPadding(0, dp(2), 0, dp(10)) })
        card.addView(status)
        card.addView(text(
            "Pick your UPI app, tap Scan, then the gallery icon, and choose the Splitr QR. " +
                "Before your PIN, check the app shows ${p.name}’s name.",
            14f, fg,
        ).apply { setPadding(0, dp(8), 0, dp(12)) })

        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        if (apps.isEmpty()) {
            list.addView(text("No UPI app found on this phone.", 15f, muted).apply { setPadding(0, dp(12), 0, dp(12)) })
        }
        for (app in apps) {
            list.addView(LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(10), 0, dp(10))
                isClickable = true
                isFocusable = true
                val ripple = TypedValue().also { theme.resolveAttribute(android.R.attr.selectableItemBackground, it, true) }
                setBackgroundResource(ripple.resourceId)
                contentDescription = "Open ${app.label}"
                addView(ImageView(this@PayActivity).apply { setImageDrawable(app.icon) }, LinearLayout.LayoutParams(dp(40), dp(40)))
                addView(text(app.label, 16f, fg).apply { setPadding(dp(14), 0, 0, 0) })
                setOnClickListener { open(app) }
            })
        }
        card.addView(ScrollView(this).apply { addView(list) }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, 1f))
        card.addView(text("Cancel", 16f, Color.parseColor("#2563EB"), bold = true).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, dp(4))
            setOnClickListener { finish() }
        })

        return FrameLayout(this).apply {
            setOnClickListener { finish() } // tap outside to close
            addView(card, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM).apply {
                topMargin = dp(80)
            })
        }
    }
}
