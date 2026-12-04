package money.splitr.probe

import android.content.Context
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Everything the probe records, kept in the app's own files folder:
 *   events.csv  one line per accessibility event: time, package, type, window class, gate cost, marker (no screen text)
 *   dumps/      full screen dumps, only for success-looking screens or when "capture next" was armed
 * Readable with: adb pull /sdcard/Android/data/money.splitr.probe/files/probe
 */
object Store {
    private const val PREFS = "probe"
    private const val MAX_EVENTS_BYTES = 2_000_000L

    fun dir(ctx: Context): File = File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "probe").apply { mkdirs() }
    fun dumpsDir(ctx: Context): File = File(dir(ctx), "dumps").apply { mkdirs() }
    private fun eventsFile(ctx: Context) = File(dir(ctx), "events.csv")

    private val ts get() = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS", Locale.US).format(Date())

    fun isArmed(ctx: Context) = ctx.getSharedPreferences(PREFS, 0).getBoolean("armed", false)
    fun setArmed(ctx: Context, on: Boolean) = ctx.getSharedPreferences(PREFS, 0).edit().putBoolean("armed", on).apply()

    @Synchronized
    fun recordEvent(ctx: Context, pkg: String, type: String, windowClass: String?, gateMicros: Long, marker: String?) {
        val f = eventsFile(ctx)
        if (f.length() > MAX_EVENTS_BYTES) f.delete()
        if (!f.exists()) f.writeText("time,package,event,window_class,gate_us,marker\n")
        f.appendText("$ts,$pkg,$type,${windowClass ?: ""},$gateMicros,${marker ?: ""}\n")
    }

    fun saveDump(ctx: Context, pkg: String, reason: String, gateMicros: Long, dumpMicros: Long, nodes: Int, body: String): File {
        val f = File(dumpsDir(ctx), "${ts.replace(':', '-')}_$pkg.txt")
        f.writeText(buildString {
            appendLine("package: $pkg")
            appendLine("reason: $reason")
            appendLine("gate_us: $gateMicros   dump_us: $dumpMicros   nodes: $nodes")
            appendLine("----")
            append(body)
        })
        return f
    }

    /** Totals per package from events.csv, for the on-screen summary. */
    fun summary(ctx: Context): String {
        val f = eventsFile(ctx)
        if (!f.exists()) return "No events yet. Turn the service on, then open a UPI app."
        data class Agg(var n: Int = 0, var gate: Long = 0, var max: Long = 0, var hits: Int = 0)
        val per = LinkedHashMap<String, Agg>()
        f.readLines().drop(1).forEach { line ->
            val c = line.split(',')
            if (c.size < 6) return@forEach
            val a = per.getOrPut(c[1]) { Agg() }
            val g = c[4].toLongOrNull() ?: 0
            a.n++; a.gate += g; a.max = maxOf(a.max, g); if (c[5].isNotEmpty()) a.hits++
        }
        return per.entries.joinToString("\n") { (p, a) ->
            "$p: ${a.n} events, gate avg ${if (a.n > 0) a.gate / a.n else 0} µs, max ${a.max} µs, success-marker hits ${a.hits}"
        }
    }

    fun clear(ctx: Context) { dir(ctx).deleteRecursively() }
}
