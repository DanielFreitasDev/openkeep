package dev.openkeep.android

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private typealias Way = (Float) -> Pair<Float, Float>

class InkTest {
    /** A line as a hand draws it at an even [speed] in units/ms, seen every [every] ms. */
    private fun draw(
        way: Way,
        tool: Tool = Tool.Pen,
        size: Float = 19f,
        length: Float = 1200f,
        speed: Float = .8f,
        every: Int = 8,
        pace: Double = .001,
    ): InkStroke {
        val (x, y) = way(0f)
        val ink = Inking(tool, 0, size, x, y, 0, pace)
        var at = 0L
        while (speed * (at + every) < length) {
            at += every
            val (nextX, nextY) = way(speed * at)
            ink.move(nextX, nextY, at)
        }
        val (endX, endY) = way(length)
        return ink.end(endX, endY, at + every)
    }

    private val across: Way = { 60 + it to 200f }

    private fun loop(radius: Float): Way = {
        300 + radius * cos(it / radius) to 300 + radius * sin(it / radius)
    }

    /** The width where it has settled, two thirds of the way along. */
    private val InkStroke.settled
        get() = widths!![widths.size * 2 / 3]

    /** How far from the middle of a loop its points are, once it is under way. */
    private val InkStroke.radii
        get() =
            (count / 6 until count * 3 / 4).map {
                hypot(points[2 * it] - 300, points[2 * it + 1] - 300)
            }

    @Test
    fun aStraightLineStaysStraightAndEndsWhereTheFingerWasLifted() {
        val line = draw(across, Tool.Marker)
        assertEquals(60f, line.points[0])
        assertTrue((0 until line.count).all { line.points[2 * it + 1] == 200f })
        assertEquals(1260f, line.points[2 * line.count - 2], .05f)
        assertEquals(19f, line.size)
        assertNull(line.widths)
    }

    @Test
    fun aWideCurveIsFollowedAndAQuickLoopTightened() {
        val wide = draw(loop(110f), Tool.Marker, length = 660f).radii
        assertTrue(wide.all { abs(it - 110) < 1 })
        val quick = draw(loop(24f), Tool.Marker, length = 900f, speed = 2.1f).radii
        assertTrue(quick.max() < 14)
    }

    @Test
    fun aTremblingHandIsSteadied() {
        val trembling: Way = { 60 + it to if ((it / 3).toInt() % 2 == 0) 199f else 201f }
        val line = draw(trembling, Tool.Marker, speed = .4f)
        val heights = (20 until line.count - 20).map { line.points[2 * it + 1] }
        assertTrue(heights.max() - heights.min() < .7f)
    }

    /** As measured on keep.google.com with the fifth size, by the speed in px/ms. */
    @Test
    fun thePenIsAsWideAsInABrowserHoweverOftenTheFingerIsSeen() {
        val measured =
            mapOf(
                .12f to 5f,
                .35f to 7f,
                .5f to 9f,
                .8f to 14f,
                1.25f to 21.5f,
                1.75f to 28f,
                2.3f to 31.5f,
            )
        for ((speed, width) in measured) for (every in listOf(1, 8, 16)) assertEquals(
            width,
            draw(across, length = 1800f, speed = speed, every = every).settled,
            .8f,
        )
    }

    /** As measured in Keep for Android on a screen of 420 dpi, by the speed in its px/ms. */
    @Test
    fun thePenIsAsWideAsInKeepOnAPhone() {
        val density = 2.625f
        val measured =
            mapOf(
                InkSize.Huge to mapOf(.1f to 27f, .3f to 28.5f, .6f to 30.8f, 1.3f to 38.5f),
                InkSize.Large to mapOf(.1f to 12.5f, .3f to 13f, .6f to 14f, 1f to 16f),
                InkSize.Medium to
                    mapOf(1.6f to 11.5f, 2.5f to 16.2f, 3f to 19.3f, 4f to 26f, 6f to 38f),
                InkSize.Small to mapOf(.1f to 3.5f, .6f to 4f, 1f to 4.5f, 1.6f to 5.5f),
                InkSize.Smaller to mapOf(.1f to 1.5f, .6f to 1.5f, 1f to 2f, 1.6f to 2f),
            )
        for ((size, widths) in measured) for ((speed, width) in widths) {
            val pace = 96 / (density * 160) / 1000.0
            val line =
                draw(
                    across,
                    size = size.width * density,
                    length = 1700f,
                    speed = speed,
                    pace = pace,
                )
            assertEquals("$size at $speed", width, line.settled, .8f)
        }
    }

    @Test
    fun thePenOpensGraduallyAndItsSizeIsItsAverageWidth() {
        val line = draw(across, speed = 3f)
        val widths = line.widths!!
        assertEquals(line.count, widths.size)
        assertEquals(3.8f, widths[0], .001f)
        for (i in 1 until widths.size) {
            val travelled = line.points[2 * i] - line.points[2 * i - 2]
            assertTrue(abs(widths[i] - widths[i - 1]) <= travelled * .033f + .001f)
        }
        assertEquals(widths.average().toFloat(), line.size, .001f)
    }

    @Test
    fun thePenThinsInATightTurn() {
        val straight = draw(across, speed = .9f).settled
        assertTrue(draw(loop(24f), speed = .9f).settled < straight * .6f)
    }

    @Test
    fun thePenGoesByTheSpeedOfTheHandWhateverTheZoom() {
        // At twice the size the same hand gets over half as much of the page.
        assertEquals(14f, draw(across, speed = .4f, pace = .002).settled, .8f)
    }

    @Test
    fun aTapLeavesADot() {
        val ink = Inking(Tool.Pen, 0, 19f, 40f, 40f, 0, .001)
        val dot = ink.end(40f, 40f, 90)
        assertArrayEquals(floatArrayOf(40f, 40f), dot.points, 0f)
        assertArrayEquals(floatArrayOf(7.125f), dot.widths, 0f)
        assertEquals(7.125f, dot.size)
    }

    @Test
    fun theLineReachesTheFingerBeforeTheSpringGetsThere() {
        val ink = Inking(Tool.Pen, 0, 19f, 60f, 200f, 0, .001)
        for (i in 1..20) ink.move(60f + i * 24, 200f, i * 8L)
        val shown = ink.shown()
        assertEquals(540f, shown.points[2 * shown.count - 2], .5f)
        assertEquals(shown.count, shown.widths!!.size)
        // To look at it does not draw.
        assertArrayEquals(shown.points, ink.shown().points, 0f)
    }

    @Test
    fun aLongPauseAndAnEndlessLineStayWithinWhatTheServerTakes() {
        val ink = Inking(Tool.Pen, 0, 19f, 60f, 200f, 0, .001)
        ink.move(61f, 200f, 3_600_000)
        for (i in 0 until STROKE_POINTS_MAX * 6 / 5) ink.move(
            60f + i * 9 % 900,
            200f,
            3_600_000L + i * 6,
        )
        val line = ink.end(60f, 200f, 3_700_000)
        assertEquals(STROKE_POINTS_MAX, line.count)
        assertEquals(line.count, line.widths!!.size)
        assertTrue(line.points.all(Float::isFinite))
    }

    @Test
    fun aStrokeComesBackAsItWasWithWhatThisVersionDoesNotKnow() {
        val data =
            """{"tool":"pen","color":"#00b0ff","size":3.5,"points":[1.25,2,3,4.5],
                "widths":[3,4],"tilt":[1,2],"by":"somebody"}"""
        val stroke = InkStroke.decode(JSONObject(data))
        assertEquals(Tool.Pen, stroke.tool)
        assertEquals(InkColor.Cyan.color, stroke.color)
        val again = stroke.turned(Turn.move(1f, 1f)).encode()
        assertEquals("somebody", again.getString("by"))
        assertEquals("[1,2]", again.getJSONArray("tilt").toString())
        assertEquals(2.25, again.getJSONArray("points").getDouble(0), 0.0)
        assertEquals("[3,4]", again.getJSONArray("widths").toString())
    }

    @Test
    fun aStrokeIsKeptWithinWhatTheServerTakes() {
        val wide = InkStroke(Tool.Marker, 0, 900f, floatArrayOf(.123456f, 1f))
        assertEquals(200.0, wide.encode().getDouble("size"), 0.0)
        assertEquals(.12, wide.encode().getJSONArray("points").getDouble(0), 0.0)
        val thin = InkStroke(Tool.Pen, 0, .24f, floatArrayOf(0f, 0f), floatArrayOf(.24f))
        assertEquals(.5, thin.encode().getDouble("size"), 0.0)
        assertEquals(.24, thin.encode().getJSONArray("widths").getDouble(0), 0.0)
    }

    @Test
    fun aServerThatDropsTheWidthsStillHasTheSameLine() {
        val line = draw(across)
        val data = line.encode()
        data.remove("widths")
        val stored = InkStroke.decode(JSONObject(data.toString()))
        assertTrue(stored.isLike(InkStroke.decode(JSONObject(line.encode().toString()))))
        assertFalse(stored.isLike(draw(across, length = 1100f)))
    }

    @Test
    fun theSizesAreThoseOfKeep() {
        val pixels = InkSize.entries.map { it.on(shown = 1080f, pixels = 1080f, density = 2.625f) }
        val measured = listOf(3f, 6f, 15.5f, 31.5f, 53.5f, 82f, 116.5f, 157.5f)
        for ((width, seen) in pixels.zip(measured)) assertEquals(seen, width, .55f)
    }
}
