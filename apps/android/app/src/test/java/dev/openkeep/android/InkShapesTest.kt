package dev.openkeep.android

import androidx.compose.ui.geometry.Rect
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.random.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class InkShapesTest {
    /** How often [Polygon.corners] go round a place, clockwise. */
    private fun Polygon.around(x: Float, y: Float): Int {
        var turns = 0
        for (i in corners.indices step 2) {
            val next = (i + 2) % corners.size
            val fromX = corners[i]
            val fromY = corners[i + 1]
            val toX = corners[next]
            val toY = corners[next + 1]
            val side = (toX - fromX) * (y - fromY) - (toY - fromY) * (x - fromX)
            if (fromY <= y && toY > y && side > 0) turns++
            if (fromY > y && toY <= y && side < 0) turns--
        }
        return turns
    }

    /** Whether a place gets ink where all parts are filled in one go. */
    private fun List<InkPart>.cover(x: Float, y: Float) =
        sumOf { part ->
            when (part) {
                is Disc -> if (hypot(x - part.x, y - part.y) <= part.radius) 1 else 0
                is Polygon -> part.around(x, y)
            }
        } != 0

    private fun List<List<InkPart>>.coats(x: Float, y: Float) = count { it.cover(x, y) }

    private fun stroke(tool: Tool, size: Float, points: FloatArray, widths: FloatArray? = null) =
        InkStroke(tool, 0, size, points, widths)

    /** A line through these corners with a point every few units. */
    private fun walk(vararg corners: Pair<Float, Float>): FloatArray {
        val points = mutableListOf(corners[0].first, corners[0].second)
        for (i in 1 until corners.size) {
            val (fromX, fromY) = corners[i - 1]
            val (toX, toY) = corners[i]
            val steps = ceil(hypot(toX - fromX, toY - fromY) / 6).toInt()
            for (k in 1..steps) {
                points += fromX + (toX - fromX) * k / steps
                points += fromY + (toY - fromY) * k / steps
            }
        }
        return points.toFloatArray()
    }

    private fun flat(points: FloatArray) = flat(points, 20.0)

    @Test
    fun theHighlighterHasSquareEndsPastTheLine() {
        val line = flat(walk(50f to 40f, 150f to 40f))
        assertEquals(1, line.coats(41f, 31f))
        assertEquals(1, line.coats(159f, 49f))
        assertEquals(0, line.coats(39f, 40f))
        assertEquals(0, line.coats(161f, 40f))
        assertEquals(0, line.coats(100f, 29f))
    }

    @Test
    fun theHighlighterLeavesASquareForATap() {
        for (points in listOf(floatArrayOf(60f, 60f), FloatArray(6) { 60f })) {
            val dot = flat(points)
            assertEquals(1, dot.coats(51f, 51f))
            assertEquals(1, dot.coats(69f, 69f))
            assertEquals(0, dot.coats(71f, 60f))
        }
    }

    @Test
    fun theHighlighterIsDarkerOnlyWhereItRunsOverItself() {
        // Right, down, left, and up through the first side.
        val loop = walk(40f to 60f, 200f to 60f, 200f to 160f, 120f to 160f, 120f to 20f)
        assertEquals(2, flat(loop).coats(120f, 60f))
        assertEquals(1, flat(loop).coats(80f, 60f))
        assertEquals(1, flat(loop).coats(160f, 60f))
        assertEquals(1, flat(loop).coats(120f, 110f))
        val back = flat(walk(40f to 60f, 200f to 60f, 40f to 60f))
        assertEquals(2, back.coats(100f, 60f))
        assertEquals(2, back.coats(190f, 60f))
    }

    /** What a finger leaves that goes along here with 600 px a second. */
    private fun highlight(size: Double, vararg corners: Pair<Double, Double>): List<List<InkPart>> {
        val (startX, startY) = corners[0]
        val x = startX.toFloat()
        val y = startY.toFloat()
        val ink = Inking(Tool.Highlighter, 0, size.toFloat(), x, y, 0, 1.0)
        var time = 0L
        for (i in 1 until corners.size) {
            val (fromX, fromY) = corners[i - 1]
            val (toX, toY) = corners[i]
            val steps = (hypot(toX - fromX, toY - fromY) / 4.8).toInt()
            for (k in 1..steps) {
                time += 8
                val t = k.toDouble() / steps
                val atX = fromX + t * (toX - fromX)
                val atY = fromY + t * (toY - fromY)
                ink.move(atX.toFloat(), atY.toFloat(), time)
            }
        }
        val (endX, endY) = corners.last()
        return ink.end(endX.toFloat(), endY.toFloat(), time).shape
    }

    @Test
    fun theHighlighterIsOneWithWhatItLeftRightBehindASharpTurn() {
        // Keep doubles from this many px behind the turn on, for a tip 116.5 px wide.
        for ((angle, way) in listOf(1 to 87, 4 to 91, 9 to 98, 15 to 109, 35 to 133, 40 to 133)) {
            val tilt = Math.toRadians(angle.toDouble())
            val turn = 500.0
            val end = 100 + 400 * sin(tilt) to turn - 400 * cos(tilt)
            val ink = highlight(116.5, 100.0 to 100.0, 100.0 to turn, end)
            // Along the left side of the way back.
            fun coats(behind: Int): Int {
                val x = 100 + behind * sin(tilt) - 56 * cos(tilt)
                val y = turn - behind * cos(tilt) - 56 * sin(tilt)
                return ink.coats(x.toFloat(), y.toFloat())
            }
            for (behind in 10..way - 16 step 10) assertEquals("$angle $behind", 1, coats(behind))
            for (behind in listOf(way + 12, way + 20)) assertEquals(
                "$angle $behind",
                2,
                coats(behind),
            )
        }
    }

    @Test
    fun theHighlighterHasNoDarkSpotsInTightTurns() {
        for (reach in listOf(30, 60)) {
            val points =
                (0..600).flatMap { listOf(100f + it, 200 + reach * sin(it * PI / 60).toFloat()) }
            val wave = flat(points.toFloatArray(), 50.0)
            for (x in 80..720 step 3) for (y in 110..290 step 3) assertTrue(
                "$x $y",
                wave.coats(x + .3f, y + .7f) <= 1,
            )
        }
    }

    @Test
    fun theHighlighterGoingUpAndDownDoublesOnlyBehindEveryTurn() {
        val points = walk(*Array(7) { 100f + 7 * it to if (it % 2 == 0) 100f else 230f })
        val ink = flat(points, 100.0)
        assertEquals(1, ink.coats(120f, 168f))
        assertEquals(4, ink.coats(120f, 110f))
        assertEquals(3, ink.coats(120f, 220f))
    }

    @Test
    fun theHighlighterFillsASmallCircleOnce() {
        val points =
            (0..90).flatMap {
                val angle = it * PI / 45
                listOf(100 + 20 * sin(angle).toFloat(), 100 - 20 * cos(angle).toFloat())
            }
        val dot = flat(points.toFloatArray(), 60.0)
        for (angle in 0..7) for (radius in listOf(3, 10, 25, 40)) {
            val x = 100 + radius * cos(angle * PI / 4 + .1).toFloat()
            val y = 100 + radius * sin(angle * PI / 4 + .1).toFloat()
            // The square ends are both at the top, and lie over what comes after and before them.
            if (y > 100) assertEquals("$x $y", 1, dot.coats(x, y))
        }
    }

    @Test
    fun theHighlighterRoundsTheOutsideOfASharpCorner() {
        val corner = flat(walk(40f to 60f, 140f to 60f, 140f to 160f))
        assertEquals(1, corner.coats(134f, 66f))
        assertEquals(1, corner.coats(146f, 54f))
        assertEquals(0, corner.coats(149.5f, 50.5f))
    }

    @Test
    fun theHighlighterCoversACurveOnce() {
        val turns = generateSequence(0.0) { it + .06 }.takeWhile { it <= PI * 1.7 }
        val points =
            turns.flatMap { listOf(200 + 90 * cos(it), 200 + 90 * sin(it)) }.map { it.toFloat() }
        val arc = stroke(Tool.Highlighter, 28f, points.toList().toFloatArray()).shape
        fun coats(angle: Double, radius: Int) =
            arc.coats((200 + radius * cos(angle)).toFloat(), (200 + radius * sin(angle)).toFloat())
        for (angle in generateSequence(.03) { it + .021 }.takeWhile { it < PI * 1.65 }) {
            for (radius in listOf(78, 90, 102)) assertTrue(coats(angle, radius) >= 1)
            assertEquals(1, minOf(coats(angle - .004, 90), coats(angle + .004, 90)))
        }
    }

    /** The least gap between a place and what the stroke should cover, below 0 inside of it. */
    private fun InkStroke.gap(x: Float, y: Float): Float {
        var least = Float.MAX_VALUE
        for (i in 0 until maxOf(1, count - 1)) {
            val next = minOf(i + 1, count - 1)
            for (k in 0..40) {
                val t = k / 40f
                val atX = points[2 * i] + (points[2 * next] - points[2 * i]) * t
                val atY = points[2 * i + 1] + (points[2 * next + 1] - points[2 * i + 1]) * t
                least = minOf(least, hypot(x - atX, y - atY) - reach(i) * (1 - t) - reach(next) * t)
            }
        }
        return least
    }

    /** Checks places all around [line] against the ink they should have. */
    private fun check(line: InkStroke, name: String, slack: Float) {
        val parts = line.shape.single()
        val random = Random(1)
        repeat(4000) {
            val i = random.nextInt(line.count)
            val reach = line.reach(i) * 1.6f + 1
            val x = line.points[2 * i] + reach * (2 * random.nextFloat() - 1)
            val y = line.points[2 * i + 1] + reach * (2 * random.nextFloat() - 1)
            val gap = line.gap(x, y)
            if (gap < -slack) assertTrue("$name: a hole at $x, $y", parts.cover(x, y))
            if (gap > slack) assertFalse("$name: a blot at $x, $y", parts.cover(x, y))
        }
    }

    @Test
    fun aRoundLineHasNoHolesAndNoBlots() {
        val random = Random(7)
        repeat(30) { round ->
            // A scribble that turns ever more sharply from one to the next.
            var angle = 0f
            var x = 200f
            var y = 200f
            val points = mutableListOf<Float>()
            val widths = mutableListOf<Float>()
            repeat(60) {
                points += x
                points += y
                widths += 2 + 18 * random.nextFloat()
                angle += (random.nextFloat() - .5f) * round / 8
                x += 5 * cos(angle)
                y += 5 * sin(angle)
            }
            // The curve strays from the straight way between the points where that turns.
            val slack = 1.2f + round / 15f
            check(stroke(Tool.Marker, 12f, points.toFloatArray()), "marker $round", slack)
            val swelling = InkStroke(Tool.Pen, 0, 10f, points.toFloatArray(), even(widths))
            check(swelling, "pen $round", slack)
        }
    }

    /** Widths that change as slowly as those of a pen do. */
    private fun even(widths: List<Float>): FloatArray {
        val out = widths.toFloatArray()
        for (i in 1 until out.size) out[i] = out[i].coerceIn(out[i - 1] - .2f, out[i - 1] + .2f)
        return out
    }

    @Test
    fun aRoundLineTurnsBackOnItself() {
        val back = stroke(Tool.Marker, 10f, floatArrayOf(0f, 0f, 100f, 0f, 50f, 0f))
        val parts = back.shape.single()
        for (x in 0..75 step 5) assertTrue(parts.cover(x.toFloat(), 4f))
        val dot = stroke(Tool.Marker, 10f, floatArrayOf(5f, 5f)).shape.single()
        assertTrue(dot.cover(8f, 8f))
        assertFalse(dot.cover(9f, 9f))
        assertEquals(Rect(0f, 0f, 10f, 10f), stroke(Tool.Marker, 10f, floatArrayOf(5f, 5f)).bounds)
    }

    @Test
    fun aLongLineIsAFewPartsOnly() {
        val points = FloatArray(4000) { if (it % 2 == 0) it / 2f else 90 * sin(it / 80f) }
        assertTrue(stroke(Tool.Marker, 12f, points).shape.single().size < 10)
    }

    private val line = stroke(Tool.Marker, 10f, floatArrayOf(100f, 100f, 200f, 100f))

    @Test
    fun aTouchReachesTheEdgeOfTheInk() {
        assertTrue(line.isNear(150f, 124f, 150f, 124f, 20f))
        assertFalse(line.isNear(150f, 126f, 150f, 126f, 20f))
        // A way that crosses the line without a stop on it.
        assertTrue(line.isNear(150f, 0f, 150f, 300f, 1f))
        assertFalse(line.isNear(250f, 0f, 250f, 300f, 1f))
        val dot = stroke(Tool.Marker, 10f, floatArrayOf(100f, 100f))
        assertTrue(dot.isNear(100f, 124f, 100f, 124f, 20f))
        assertFalse(dot.isNear(100f, 126f, 100f, 126f, 20f))
    }

    @Test
    fun aFrameTakesWhatItTouches() {
        assertTrue(line.isIn(Rect(0f, 0f, 300f, 300f)))
        assertTrue("within the ink", line.isIn(Rect(140f, 98f, 150f, 99f)))
        assertTrue("without a width", line.isIn(Rect(150f, 50f, 150f, 150f)))
        assertTrue("just its edge", line.isIn(Rect(120f, 104f, 140f, 140f)))
        assertFalse(line.isIn(Rect(120f, 106f, 140f, 140f)))
        val slope = stroke(Tool.Marker, 4f, floatArrayOf(0f, 0f, 100f, 100f))
        assertFalse("in the room of the ink, but not on it", slope.isIn(Rect(60f, 5f, 90f, 40f)))
    }
}
