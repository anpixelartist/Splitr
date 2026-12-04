package money.splitr.probe

import android.accessibilityservice.AccessibilityService
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Spike: can we read the "Payment successful" page of UPI apps, and what does it cost?
 *
 * Android only sends us events from the packages in res/xml/probe_service.xml.
 * Per event we run the cheap gate (search for success words) and time it.
 * When a success word shows up, we dump that window twice (the page often fills in
 * over a second or two), at most once per "success episode" per app.
 */
class ProbeService : AccessibilityService() {

    private val main = Handler(Looper.getMainLooper())
    /** package -> time the current success episode started */
    private val episodes = HashMap<String, Long>()

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        val pkg = event.packageName?.toString() ?: return
        val type = when (event.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> "state"
            AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED -> "content"
            else -> event.eventType.toString()
        }
        // The window/activity class name is cheap and may be enough to spot the success page
        val windowClass = if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) event.className?.toString() else null

        val t0 = SystemClock.elapsedRealtimeNanos()
        val root = rootInActiveWindow
        val marker = if (root != null && root.packageName?.toString() == pkg) findMarker(root) else null
        val gateUs = (SystemClock.elapsedRealtimeNanos() - t0) / 1000
        Store.recordEvent(this, pkg, type, windowClass, gateUs, marker)

        val now = SystemClock.elapsedRealtime()
        val episodeStart = episodes[pkg]
        if (episodeStart != null && now - episodeStart > EPISODE_MS) episodes.remove(pkg)

        if (marker != null && !episodes.containsKey(pkg)) {
            episodes[pkg] = now
            scheduleDump(pkg, "marker '$marker' +${FIRST_DUMP_MS}ms", gateUs, FIRST_DUMP_MS)
            scheduleDump(pkg, "marker '$marker' +${SECOND_DUMP_MS}ms", gateUs, SECOND_DUMP_MS)
        } else if (Store.isArmed(this) && event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            Store.setArmed(this, false)
            scheduleDump(pkg, "armed (capture next screen)", gateUs, FIRST_DUMP_MS)
        }
    }

    private fun findMarker(root: AccessibilityNodeInfo): String? {
        for (m in MARKERS) {
            if (root.findAccessibilityNodeInfosByText(m).isNotEmpty()) return m
        }
        return null
    }

    private fun scheduleDump(pkg: String, reason: String, gateUs: Long, delayMs: Long) {
        main.postDelayed({
            val root = rootInActiveWindow ?: return@postDelayed
            if (root.packageName?.toString() != pkg) return@postDelayed
            val t = SystemClock.elapsedRealtimeNanos()
            val sb = StringBuilder()
            val count = intArrayOf(0)
            dump(root, 0, sb, count)
            val dumpUs = (SystemClock.elapsedRealtimeNanos() - t) / 1000
            Store.saveDump(this, pkg, reason, gateUs, dumpUs, count[0], sb.toString())
        }, delayMs)
    }

    private fun dump(node: AccessibilityNodeInfo?, depth: Int, sb: StringBuilder, count: IntArray) {
        if (node == null || count[0] >= MAX_NODES) return
        count[0]++
        val r = Rect().also { node.getBoundsInScreen(it) }
        sb.append("  ".repeat(depth))
            .append(node.className?.toString()?.substringAfterLast('.') ?: "?")
        node.viewIdResourceName?.let { sb.append(" id=").append(it.substringAfter(":id/")) }
        node.text?.let { sb.append(" text=\"").append(it).append('"') }
        node.contentDescription?.let { sb.append(" desc=\"").append(it).append('"') }
        if (Build.VERSION.SDK_INT >= 26) node.hintText?.let { sb.append(" hint=\"").append(it).append('"') }
        if (node.isClickable) sb.append(" [click]")
        if (!node.isVisibleToUser) sb.append(" [hidden]")
        sb.append(" @").append(r.toShortString()).append('\n')
        for (i in 0 until node.childCount) dump(node.getChild(i), depth + 1, sb, count)
    }

    override fun onInterrupt() {}

    companion object {
        // Matched case-insensitively as substrings by findAccessibilityNodeInfosByText
        val MARKERS = listOf("successful", "success", "paid", "sent", "completed", "done", "सफल")
        const val EPISODE_MS = 10_000L
        const val FIRST_DUMP_MS = 700L
        const val SECOND_DUMP_MS = 2_500L
        const val MAX_NODES = 3_000
    }
}
