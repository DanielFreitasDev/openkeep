package dev.openkeep.android

import androidx.annotation.ColorInt
import androidx.annotation.StringRes
import androidx.compose.ui.geometry.Rect
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.math.sin
import org.json.JSONArray
import org.json.JSONObject

/** What a finger does on a drawing. The last three leave ink. */
internal enum class Tool(@param:StringRes val label: Int, private val key: String? = null) {
    Select(R.string.ink_select),
    Erase(R.string.ink_erase),
    Pen(R.string.ink_pen, "pen"),
    Marker(R.string.ink_marker, "marker"),
    Highlighter(R.string.ink_highlighter, "highlighter");

    /** What the server calls the ink of this tool. */
    val ink
        get() = checkNotNull(key)

    val hasInk
        get() = key != null
}

/** The most points of one stroke that the server takes. */
internal const val STROKE_POINTS_MAX = 10_000

/** How thin and how wide a stroke may be for the server. */
private const val SIZE_MIN = .5f
private const val SIZE_MAX = 200f

/** Drawings go to the server in hundredths of the units of their page. */
private fun Float.hundredths() = (this * 100.0).roundToLong() / 100.0

private fun List<Double>.json() = JSONArray(this)

private fun JSONArray.floats() = FloatArray(length()) { getDouble(it).toFloat() }

/**
 * A stroke of a drawing, in the units of its page. It stays as it is: whoever changes it gets
 * another one with the same [key].
 */
internal class InkStroke(
    val tool: Tool,
    @param:ColorInt val color: Int,
    /** How wide it is, on average if that changes along the way. */
    val size: Float,
    /** The points it runs through, x and y in turn. */
    val points: FloatArray,
    /** How wide it is at each point, unless that is always the same. */
    val widths: FloatArray? = null,
    /** What else the server has of it. */
    private val rest: JSONObject? = null,
    /** Tells it from the others for as long as the drawing is open. */
    val key: Int = ++keys,
) {
    val count
        get() = points.size / 2

    fun reach(at: Int) = (widths?.getOrNull(at) ?: size) / 2

    /** How the stroke is painted. It is worth keeping: working it out takes a while. */
    val shape: List<List<InkPart>> by lazy(LazyThreadSafetyMode.PUBLICATION) { shape() }

    /** The room it takes up. */
    val bounds: Rect by lazy(LazyThreadSafetyMode.PUBLICATION) { extent() }

    fun turned(by: Turn): InkStroke {
        val moved = FloatArray(points.size)
        for (i in 0 until count) {
            moved[2 * i] = by.x(points[2 * i], points[2 * i + 1])
            moved[2 * i + 1] = by.y(points[2 * i], points[2 * i + 1])
        }
        val scale = by.scale
        val wide = widths?.let { all -> FloatArray(all.size) { all[it] * scale } }
        return InkStroke(tool, color, size * scale, moved, wide, rest, key)
    }

    fun encode(): JSONObject {
        val data = JSONObject()
        rest?.keys()?.forEach { data.put(it, rest.get(it)) }
        data.put("tool", tool.ink)
        data.put("color", "#%06x".format(color and 0xffffff))
        data.put("size", size.coerceIn(SIZE_MIN, SIZE_MAX).hundredths())
        data.put("points", points.map { it.hundredths() }.json())
        if (widths != null)
            data.put("widths", widths.map { it.coerceAtMost(SIZE_MAX).hundredths() }.json())
        return data
    }

    /** Whether this is the same line, whatever became of the widths on an older server. */
    fun isLike(other: InkStroke) =
        tool == other.tool && color == other.color && points.contentEquals(other.points)

    companion object {
        /** The widest that a stroke may get. */
        const val WIDEST = SIZE_MAX

        private val known = setOf("tool", "color", "size", "points", "widths")

        private var keys = 0

        fun decode(data: JSONObject): InkStroke {
            val points = data.getJSONArray("points").floats()
            val widths = data.optJSONArray("widths")?.floats()
            val rest = JSONObject()
            for (name in data.keys()) if (name !in known) rest.put(name, data.get(name))
            return InkStroke(
                Tool.entries.find { it.hasInk && it.ink == data.getString("tool") } ?: Tool.Marker,
                data.getString("color").drop(1).toInt(16) or (0xff shl 24),
                data.getDouble("size").toFloat(),
                points,
                widths?.takeIf { it.size == points.size / 2 },
                rest.takeIf { it.length() > 0 },
            )
        }
    }
}

/**
 * A line that a hand is drawing, from the press to the lift.
 *
 * Keep's ink does not follow the finger; it follows a weight that the finger pulls on a spring.
 * That is Google's open-source ink-stroke-modeler, whose default numbers these are. The spring is
 * what steadies a trembling hand and tightens a quick loop. The web client draws the same way.
 *
 * [pace] turns units of the page per second into the speed of the hand, in px/ms on a screen of 96
 * dpi. Points closer than [gap] to the one before are left out.
 */
internal class Inking(
    private val tool: Tool,
    @param:ColorInt private val color: Int,
    private val size: Float,
    x: Float,
    y: Float,
    private var at: Long,
    private val pace: Double,
    private val gap: Float = MIN_GAP,
) {
    /** The weight: where it is, how fast it goes per second and how wide the line is there. */
    private class Tip(
        val x: Double,
        val y: Double,
        val vx: Double,
        val vy: Double,
        val width: Double,
    )

    /** Points with their widths, which grow as they are added. */
    private class Trail(var count: Int, var points: FloatArray, var widths: FloatArray) {
        fun copy() = Trail(count, points.copyOf(), widths.copyOf())

        fun add(tip: Tip, gap: Float) {
            val x = tip.x.toFloat()
            val y = tip.y.toFloat()
            if (count == STROKE_POINTS_MAX) return
            if (count > 0 && hypot(x - points[2 * count - 2], y - points[2 * count - 1]) < gap)
                return
            if (count == widths.size) {
                points = points.copyOf(4 * count)
                widths = widths.copyOf(2 * count)
            }
            points[2 * count] = x
            points[2 * count + 1] = y
            widths[count++] = tip.width.toFloat()
        }
    }

    private val swells = tool == Tool.Pen
    private var toX = x.toDouble()
    private var toY = y.toDouble()
    private var tip = Tip(toX, toY, 0.0, 0.0, size * PEN_START)
    private val trail = Trail(0, FloatArray(256), FloatArray(128)).apply { add(tip, 0f) }

    /** The finger moved, and was at [x], [y] when the clock showed [time] ms. */
    fun move(x: Float, y: Float, time: Long) {
        val elapsed = (time - at).coerceIn(0, PAUSE_MS).toDouble()
        val steps = maxOf(1, ceil(elapsed / STEP_MS).toInt())
        val (fromX, fromY) = toX to toY
        for (i in 1..steps) {
            val part = i.toDouble() / steps
            tip = pull(tip, fromX + (x - fromX) * part, fromY + (y - fromY) * part, elapsed / steps)
            trail.add(tip, gap)
        }
        toX = x.toDouble()
        toY = y.toDouble()
        at = time
    }

    /** One step of the weight towards the finger. */
    private fun pull(from: Tip, x: Double, y: Double, ms: Double): Tip {
        val seconds = ms / 1000
        val ax = (x - from.x) / SPRING - DRAG * from.vx
        val ay = (y - from.y) / SPRING - DRAG * from.vy
        val vx = from.vx + ax * seconds
        val vy = from.vy + ay * seconds
        val nextX = from.x + vx * seconds
        val nextY = from.y + vy * seconds
        val speed = hypot(vx, vy)
        val turning = if (speed > 0) abs(ax * vy - ay * vx) / (speed * speed) else 0.0
        val slowed = PEN_TURN * turning
        val hand = speed * pace * exp(-slowed * slowed / 2)
        val limit = PEN_SLOPE * hypot(nextX - from.x, nextY - from.y)
        val change = size * share(hand) - from.width
        return Tip(nextX, nextY, vx, vy, from.width + change.coerceIn(-limit, limit))
    }

    /** The steps that bring the end to the finger, halved whenever one would go past it. */
    private fun catchUp(): List<Tip> {
        val steps = mutableListOf<Tip>()
        var last = tip
        var ms = STEP_MS
        repeat(CATCH_UP_STEPS) {
            val next = pull(last, toX, toY, ms)
            val dx = next.x - last.x
            val dy = next.y - last.y
            if (hypot(dx, dy) < CAUGHT_UP) return steps
            if ((toX - last.x) * dx + (toY - last.y) * dy < dx * dx + dy * dy) {
                ms /= 2
                return@repeat
            }
            steps.add(next)
            last = next
            if (hypot(toX - last.x, toY - last.y) < CAUGHT_UP) return steps
        }
        return steps
    }

    private fun complete(): Trail {
        val whole = trail.copy()
        val ahead = catchUp()
        for (step in ahead) whole.add(step, gap)
        whole.add(ahead.lastOrNull() ?: tip, .01f)
        return whole
    }

    /** The stroke as it shows now, its end drawn out to where the finger already is. */
    fun shown() = complete().stroke(size, key = 0)

    /** The stroke once the finger is lifted. */
    fun end(x: Float, y: Float, time: Long): InkStroke {
        move(x, y, time)
        val whole = complete()
        if (!swells) return whole.stroke(size)
        val (firstX, firstY) = whole.points
        val still =
            (0 until whole.count).all {
                abs(whole.points[2 * it] - firstX) < 1 && abs(whole.points[2 * it + 1] - firstY) < 1
            }
        if (still) whole.widths.fill(size * PEN_DOT)
        // The average is for whoever draws the stroke without a look at its widths.
        return whole.stroke(whole.widths.take(whole.count).average().toFloat())
    }

    private fun Trail.stroke(size: Float, key: Int? = null): InkStroke {
        val points = points.copyOf(2 * count)
        val widths = if (swells) widths.copyOf(count) else null
        return if (key == null) InkStroke(tool, color, size, points, widths)
        else InkStroke(tool, color, size, points, widths, key = key)
    }

    private companion object {
        const val SPRING = 11.0 / 32_400
        const val DRAG = 72.0

        /** The weight moves at least this often, however rarely the screen reports the finger. */
        const val STEP_MS = 1000.0 / 180

        /** Longer than the spring takes to settle: a pause needs no more steps than this. */
        const val PAUSE_MS = 1000L

        /** The end catches up with the finger in this many steps, or comes this close. */
        const val CATCH_UP_STEPS = 20
        const val CAUGHT_UP = .001

        const val MIN_GAP = .35f

        /**
         * The pen swells with the speed of the hand, by the same curve at every size: px/ms, and
         * the share of the size. Measured with strokes of a known speed on Keep's own screen.
         */
        val PEN_CURVE =
            listOf(
                0.0 to .23,
                .11 to .256,
                .23 to .299,
                .37 to .37,
                .57 to .52,
                .91 to .82,
                1.14 to 1.03,
                1.75 to 1.47,
                2.3 to 1.65,
                3.0 to 1.75,
            )

        /** Every line begins with this share, however fast the hand. */
        const val PEN_START = .2

        /** A turn counts as slowing down, more so the tighter it is: seconds, for radians/s. */
        const val PEN_TURN = .038

        /** The line opens and closes by no more than this on its way: hence its thin ends. */
        const val PEN_SLOPE = .033

        /** A tap leaves a dot of this share. */
        const val PEN_DOT = .375f

        fun share(speed: Double): Double {
            var (fromSpeed, fromShare) = PEN_CURVE.first()
            for ((toSpeed, toShare) in PEN_CURVE) {
                if (speed < toSpeed)
                    return fromShare +
                        (toShare - fromShare) * (speed - fromSpeed) / (toSpeed - fromSpeed)
                fromSpeed = toSpeed
                fromShare = toShare
            }
            return fromShare
        }
    }
}

/** The colors of the ink, eight to a row with what opens the palette in the place of the eighth. */
internal enum class InkColor(@param:ColorInt val color: Int, @param:StringRes val label: Int) {
    Black(0xff000000.toInt(), R.string.ink_black),
    Red(0xffff5252.toInt(), R.string.ink_red),
    Yellow(0xffffeb3b.toInt(), R.string.ink_yellow),
    Green(0xff00c853.toInt(), R.string.ink_green),
    Cyan(0xff00b0ff.toInt(), R.string.ink_cyan),
    Purple(0xffd500f9.toInt(), R.string.ink_purple),
    Brown(0xff8d6e63.toInt(), R.string.ink_brown),
    White(0xfffafafa.toInt(), R.string.ink_white),
    Crimson(0xffa52714.toInt(), R.string.ink_crimson),
    Amber(0xffee8100.toInt(), R.string.ink_amber),
    Avocado(0xff558b2f.toInt(), R.string.ink_avocado),
    Cobalt(0xff01579b.toInt(), R.string.ink_cobalt),
    DeepPurple(0xff8e24aa.toInt(), R.string.ink_deep_purple),
    DarkBrown(0xff4e342e.toInt(), R.string.ink_dark_brown),
    DarkGray(0xff90a4ae.toInt(), R.string.ink_dark_gray),
    HotPink(0xffff4081.toInt(), R.string.ink_hot_pink),
    Orange(0xffff6e40.toInt(), R.string.ink_orange),
    Lime(0xffaeea00.toInt(), R.string.ink_lime),
    Blue(0xff304ffe.toInt(), R.string.ink_blue),
    Violet(0xff7c4dff.toInt(), R.string.ink_violet),
    Teal(0xff1de9b6.toInt(), R.string.ink_teal),
    LightGray(0xffcfd8dc.toInt(), R.string.ink_light_gray),
    LightPink(0xfff8bbd0.toInt(), R.string.ink_light_pink),
    LightOrange(0xffffccbc.toInt(), R.string.ink_light_orange),
    LightGreen(0xfff0f4c3.toInt(), R.string.ink_light_green),
    LightBlue(0xff9fa8da.toInt(), R.string.ink_light_blue),
    Lavender(0xffd1c4e9.toInt(), R.string.ink_lavender),
    LightTeal(0xffb2dfdb.toInt(), R.string.ink_light_teal),
}

/** How wide the ink is, thinnest first, with the size of the dot that stands for it. */
internal enum class InkSize(@param:StringRes val label: Int, val dot: Float) {
    Tiny(R.string.ink_tiny, 2f),
    Smaller(R.string.ink_smaller, 4f),
    Small(R.string.ink_small, 8f),
    Medium(R.string.ink_medium, 12f),
    Large(R.string.ink_large, 16f),
    Larger(R.string.ink_larger, 20f),
    Huge(R.string.ink_huge, 24f),
    Enormous(R.string.ink_enormous, 28f);

    /** The width in dp while the page is as wide as the screen. */
    val width: Float
        get() {
            val share = ordinal / 7f
            return 1.2f + 58.8f * share * share
        }
}

/** What a tool draws with. */
internal data class InkLook(val color: InkColor, val size: InkSize)

/** A move, a turn and a change of size in one: what becomes of a chosen part of a drawing. */
internal class Turn(private val a: Float, private val b: Float, val dx: Float, val dy: Float) {
    val scale = hypot(a, b)

    val angle = atan2(b, a).toDouble()

    fun x(x: Float, y: Float) = a * x - b * y + dx

    fun y(x: Float, y: Float) = b * x + a * y + dy

    /** The numbers in the order in which a matrix of three rows has them. */
    val matrix
        get() = floatArrayOf(a, -b, dx, b, a, dy, 0f, 0f, 1f)

    companion object {
        val None = Turn(1f, 0f, 0f, 0f)

        fun move(dx: Float, dy: Float) = Turn(1f, 0f, dx, dy)

        /** Turns by [angle] and grows to [scale] around a point, then moves on by [dx] and [dy]. */
        fun around(
            x: Float,
            y: Float,
            scale: Float = 1f,
            angle: Double = 0.0,
            dx: Float = 0f,
            dy: Float = 0f,
        ): Turn {
            val a = (scale * cos(angle)).toFloat()
            val b = (scale * sin(angle)).toFloat()
            return Turn(a, b, x - (a * x - b * y) + dx, y - (b * x + a * y) + dy)
        }
    }
}

/** The width of this size on a page of which [shown] units fill the width of [pixels]. */
internal fun InkSize.on(shown: Float, pixels: Float, density: Float) =
    width * density * shown / pixels

/** Whole numbers for a page, which the server wants between these. */
internal fun Float.side() = roundToInt().coerceIn(16, PAGE_SIDE_MAX)
