package dev.openkeep.android

import androidx.compose.ui.geometry.Rect
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/** A part of what a stroke covers. All of them go round clockwise, so that they add up. */
internal sealed interface InkPart

/** A shape with straight sides between its [corners], x and y in turn. */
internal class Polygon(val corners: FloatArray) : InkPart

internal class Disc(val x: Float, val y: Float, val radius: Float) : InkPart

/** A list of points that grows. */
private class Points {
    private var all = FloatArray(64)
    var count = 0
        private set

    fun add(x: Double, y: Double) {
        if (2 * count == all.size) all = all.copyOf(4 * count)
        all[2 * count] = x.toFloat()
        all[2 * count + 1] = y.toFloat()
        count++
    }

    fun toArray() = all.copyOf(2 * count)

    /** These points, and then those of [other] from the last to the first. */
    fun and(other: Points): FloatArray {
        val whole = all.copyOf(2 * (count + other.count))
        for (i in 0 until other.count) {
            val from = other.count - 1 - i
            whole[2 * (count + i)] = other.all[2 * from]
            whole[2 * (count + i) + 1] = other.all[2 * from + 1]
        }
        return whole
    }
}

/** The middle of a stroke as it is drawn, in straight steps that nobody can see. */
private class Middle(val points: FloatArray, val reaches: FloatArray) {
    val count
        get() = reaches.size

    fun x(i: Int) = points[2 * i].toDouble()

    fun y(i: Int) = points[2 * i + 1].toDouble()
}

/** Curves through the middles between the points of the stroke, with its width along them. */
private fun InkStroke.middle(): Middle {
    val line = Points()
    val reaches = mutableListOf(reach(0))
    var x = points[0].toDouble()
    var y = points[1].toDouble()
    var reach = reach(0).toDouble()
    line.add(x, y)
    for (i in 1 until count - 1) {
        val bendX = points[2 * i].toDouble()
        val bendY = points[2 * i + 1].toDouble()
        val bendReach = reach(i).toDouble()
        val toX = (bendX + points[2 * i + 2]) / 2
        val toY = (bendY + points[2 * i + 3]) / 2
        val toReach = (bendReach + reach(i + 1)) / 2
        // A step of 1/k strays from the curve by bend / 4k², here by .02 units at the most.
        val bend = hypot(x - 2 * bendX + toX, y - 2 * bendY + toY)
        val steps = ceil(sqrt(bend * 13)).toInt().coerceIn(1, 24)
        for (k in 1..steps) {
            val t = k.toDouble() / steps
            val a = (1 - t) * (1 - t)
            val b = 2 * t * (1 - t)
            val c = t * t
            line.add(a * x + b * bendX + c * toX, a * y + b * bendY + c * toY)
            reaches.add((a * reach + b * bendReach + c * toReach).toFloat())
        }
        x = toX
        y = toY
        reach = toReach
    }
    if (count > 1) {
        line.add(points[2 * count - 2].toDouble(), points[2 * count - 1].toDouble())
        reaches.add(reach(count - 1))
    }
    return Middle(line.toArray(), reaches.toFloatArray())
}

/**
 * What the stroke covers, in layers that are painted one after the other. Only the highlighter,
 * which one can see through, has more than one of them: it is darker where it runs over itself.
 */
internal fun InkStroke.shape(): List<List<InkPart>> =
    when {
        points.isEmpty() -> emptyList()
        tool == Tool.Highlighter -> flat(middle().points, size.toDouble())
        else -> listOf(round(middle()))
    }

/** A turn sharper than this gets a round corner, a gentler one a pointed one. */
private const val ROUND_TURN = PI / 6

/** A line with round ends that is as wide everywhere as [line] says. */
private fun round(line: Middle): List<InkPart> {
    val parts = mutableListOf<InkPart>()
    var left = Points()
    var right = Points()
    fun disc(i: Int) = parts.add(Disc(line.x(i).toFloat(), line.y(i).toFloat(), line.reaches[i]))
    fun edge(i: Int, dx: Double, dy: Double, reach: Double) {
        left.add(line.x(i) + dy * reach, line.y(i) - dx * reach)
        right.add(line.x(i) - dy * reach, line.y(i) + dx * reach)
    }
    fun finish() {
        if (left.count > 1) parts.add(Polygon(left.and(right)))
        left = Points()
        right = Points()
    }
    disc(0)
    var dx = 0.0
    var dy = 0.0
    var length = 0.0
    var last = 0
    for (i in 1 until line.count) {
        val nextLength = hypot(line.x(i) - line.x(last), line.y(i) - line.y(last))
        if (nextLength < 1e-3) continue
        val nextX = (line.x(i) - line.x(last)) / nextLength
        val nextY = (line.y(i) - line.y(last)) / nextLength
        val reach = line.reaches[last].toDouble()
        if (length == 0.0) edge(last, nextX, nextY, reach)
        else {
            val turn = abs(atan2(dx * nextY - dy * nextX, dx * nextX + dy * nextY))
            // Further in than half the way to the next corner, the edges would cross.
            val fits = reach * tan(turn / 2) <= minOf(length, nextLength) / 2
            if (turn < ROUND_TURN && fits) {
                val half = cos(turn / 2)
                edge(last, (dx + nextX) / (2 * half), (dy + nextY) / (2 * half), reach / half)
            } else {
                edge(last, dx, dy, reach)
                finish()
                disc(last)
                edge(last, nextX, nextY, reach)
            }
        }
        dx = nextX
        dy = nextY
        length = nextLength
        last = i
    }
    if (length > 0) {
        edge(last, dx, dy, line.reaches[last].toDouble())
        finish()
        disc(last)
    }
    return parts
}

private class Vec(val x: Double, val y: Double)

/** Where a flat tip is, in which direction it goes and how much of its way it has behind it. */
private class TipPlace(val at: Vec, val way: Vec, val along: Double)

/** What lies this far to the right of the tip's middle. */
private fun TipPlace.beside(by: Double) = Vec(at.x - way.y * by, at.y + way.x * by)

/** On a gentle curve, a stretch that has turned this much could soon meet itself. */
private const val STRETCH_TURN = PI / 2

/** The tip has gone straight back. */
private const val REVERSAL_TURN = .997 * PI

/** A tight turn that has come this far around meets the stroke from the other side. */
private const val AROUND_TURN = 1.5 * PI

/** The inside of a turn runs backwards when its radius is smaller than this part of the width. */
private const val TIGHT = .43

/**
 * Behind a tight turn the ink becomes one with that before it, as long as the inside of the stroke
 * has not come further than this, in widths of the tip: measured along its way, or else along the
 * side of the stroke before the turn. Both were measured on Keep.
 */
private const val JOINED_TRAVEL = 2.13
private const val JOINED_BACK = 1.05

/** The points of a line that are at least [step] apart. A resting hand's trembling is no way. */
private fun spaced(points: FloatArray, step: Double): List<Vec> {
    val out = mutableListOf<Vec>()
    var end: Vec? = null
    for (i in 0 until points.size / 2) {
        end = Vec(points[2 * i].toDouble(), points[2 * i + 1].toDouble())
        val last = out.lastOrNull()
        if (last == null || hypot(end.x - last.x, end.y - last.y) >= step) out.add(end)
    }
    val last = out.lastOrNull()
    if (end != null && last != null && end !== last)
        if (hypot(end.x - last.x, end.y - last.y) > .01) {
            if (out.size > 1) out.removeAt(out.lastIndex)
            out.add(end)
        }
    return out
}

/** Where the tip is at every point of [path]. Its direction is that of the [span] around there. */
private fun places(path: List<Vec>, span: Double): List<TipPlace> {
    val along = DoubleArray(path.size)
    for (i in 1 until path.size) along[i] =
        along[i - 1] + hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
    fun at(way: Double, before: Int): Vec {
        val from = path[before]
        val to = path[before + 1]
        val t = (way - along[before]) / (along[before + 1] - along[before])
        return Vec(from.x + t * (to.x - from.x), from.y + t * (to.y - from.y))
    }
    var first = 0
    var last = 0
    var way = Vec(1.0, 0.0)
    return path.mapIndexed { i, here ->
        val start = (along[i] - span / 2).coerceAtMost(along.last() - span).coerceAtLeast(0.0)
        val end = minOf(start + span, along.last())
        while (first < path.size - 2 && along[first + 1] <= start) first++
        while (last < path.size - 2 && along[last + 1] <= end) last++
        val from = at(start, first)
        val to = at(end, last)
        val length = hypot(to.x - from.x, to.y - from.y)
        // Where the hand turns straight back, there is no direction for a moment.
        if (length > 1e-6) way = Vec((to.x - from.x) / length, (to.y - from.y) / length)
        TipPlace(here, way, along[i])
    }
}

/** A polygon that goes round clockwise, whichever way [corners] do. */
private fun wound(vararg corners: Vec): Polygon {
    var area = 0.0
    for (i in corners.indices) {
        val next = corners[(i + 1) % corners.size]
        area += corners[i].x * next.y - next.x * corners[i].y
    }
    val out = Points()
    val round = if (area >= 0) corners.asList() else corners.reversed()
    for (corner in round) out.add(corner.x, corner.y)
    return Polygon(out.toArray())
}

/** What a flat tip covers, sorted into layers. */
private class FlatInk(private val reach: Double) {
    val layers = mutableListOf<MutableList<InkPart>>()
    private var layer = -1
    private var left = Points()
    private var right = Points()

    /** In a turn, the outside is drawn with steps that nobody can see. */
    private val step = (2 * sqrt(.1 / reach)).coerceAtMost(PI / 12)

    private fun add(place: TipPlace) {
        place.beside(-reach).let { left.add(it.x, it.y) }
        place.beside(reach).let { right.add(it.x, it.y) }
    }

    fun finish() {
        if (left.count > 1) layers[layer].add(Polygon(left.and(right)))
        left = Points()
        right = Points()
    }

    /** Covers what the tip does on its way from [a] to [b], where it turns by [turn]. */
    fun cover(a: TipPlace, b: TipPlace, turn: Double, into: Int) {
        if (into != layer) {
            finish()
            layer = into
            while (layers.size <= into) layers.add(mutableListOf())
            add(a)
        }
        val length = b.along - a.along
        if (reach * abs(turn) <= length) return add(b)
        // Further in than what it turns around, the tip only goes back over the ink.
        finish()
        val side = if (turn > 0) 1 else -1
        val inside = side * length / abs(turn)
        val steps = ceil(abs(turn) / step).toInt()
        val outside =
            Array(steps + 1) {
                val t = it.toDouble() / steps
                val cos = cos(turn * t)
                val sin = sin(turn * t)
                val way = Vec(a.way.x * cos - a.way.y * sin, a.way.x * sin + a.way.y * cos)
                val at = Vec(a.at.x + t * (b.at.x - a.at.x), a.at.y + t * (b.at.y - a.at.y))
                TipPlace(at, way, 0.0).beside(-side * reach)
            }
        layers[layer].add(wound(a.beside(inside), *outside, b.beside(inside)))
        add(b)
    }
}

/** A tight turn to one [side] (1 is right), which began at [first], and what came after it. */
private class Bend(val side: Int, val first: TipPlace, private val width: Double) {
    /** Where the turn last went on. */
    var last = first.along

    private var turned = 0.0
    private var travel = 0.0

    /** The inside of the stroke at the beginning. */
    private val corner = first.beside(side * width / 2)

    /** Goes on to [to] with a turn by [turn]. Tells whether the ink is still one with the old. */
    fun joins(from: TipPlace, to: TipPlace, turn: Double): Boolean {
        turned += side * turn
        travel += abs(to.along - from.along - side * turn * width / 2)
        return turned < AROUND_TURN &&
            travel < JOINED_TRAVEL * width &&
            back(to) < JOINED_BACK * width
    }

    /** How far back along the old side the tip is, once it goes that way. */
    private fun back(to: TipPlace): Double {
        val facing = first.way.x * to.way.x + first.way.y * to.way.y
        if (facing > -.5) return 0.0
        val x = corner.x - to.at.x
        val y = corner.y - to.at.y
        return (to.way.x * x + to.way.y * y) / facing
    }
}

/**
 * What a square, flat tip as wide as [width] covers, in layers that show through each other. The
 * ink is even within one of them and doubles where two cross. As in Keep, a stroke that crosses
 * itself doubles, but right behind a tight turn it does not: there it is in the layer of what lies
 * as far before the turn.
 */
internal fun flat(points: FloatArray, width: Double): List<List<InkPart>> {
    val reach = width / 2
    val path = spaced(points, (width / 32).coerceIn(.1, 1.5))
    val start = path.firstOrNull() ?: return emptyList()
    if (path.size == 1) {
        val left = start.x - reach
        val top = start.y - reach
        val right = start.x + reach
        val bottom = start.y + reach
        return listOf(
            listOf(wound(Vec(left, top), Vec(right, top), Vec(right, bottom), Vec(left, bottom)))
        )
    }
    val places = places(path, minOf(width / 4, 8.0))
    val ink = FlatInk(reach)
    // The layer of the way up to each place.
    val layers = IntArray(places.size)
    var layer = 0
    var count = 1
    var stretch = 0.0
    var bend: Bend? = null
    // The place whose way lies as far before the bend as the tip is behind it.
    var mirror = 0
    // The tip is square: it reaches past both ends.
    fun past(end: TipPlace, by: Double) =
        TipPlace(Vec(end.at.x + by * end.way.x, end.at.y + by * end.way.y), end.way, end.along + by)
    ink.cover(past(places.first(), -reach), places.first(), 0.0, layer)
    for (i in 1 until places.size) {
        val a = places[i - 1]
        val b = places[i]
        val cross = a.way.x * b.way.y - a.way.y * b.way.x
        val turn = atan2(cross, a.way.x * b.way.x + a.way.y * b.way.y)
        if (abs(turn) > REVERSAL_TURN) {
            // Both ways have the round end.
            val turned = TipPlace(a.at, b.way, a.along)
            ink.cover(a, turned, turn, layer)
            layer = count++
            ink.cover(a, turned, turn, layer)
            ink.cover(turned, b, 0.0, layer)
            layers[i] = layer
            bend = null
            stretch = 0.0
            continue
        }
        if (abs(turn) * TIGHT * width > b.along - a.along) {
            val side = if (turn > 0) 1 else -1
            if (bend?.side != side || a.along - bend.last > width / 4) {
                bend = Bend(side, a, width)
                mirror = i - 1
            }
            bend.last = b.along
        }
        val now = bend
        if (now != null && now.joins(a, b, turn)) {
            val along = now.first.along - (b.along - now.last)
            while (mirror > 1 && places[mirror - 1].along >= along) mirror--
            layer = layers[mirror]
            stretch = 0.0
        } else {
            stretch += abs(turn)
            if (now != null || stretch > STRETCH_TURN) {
                bend = null
                layer = count++
                stretch = 0.0
            }
        }
        layers[i] = layer
        ink.cover(a, b, turn, layer)
    }
    ink.cover(places.last(), past(places.last(), reach), 0.0, layer)
    ink.finish()
    return ink.layers
}

/** The room that a stroke takes up. */
internal fun InkStroke.extent(): Rect {
    var room: Rect? = null
    fun add(left: Float, top: Float, right: Float, bottom: Float) {
        room = Rect(left, top, right, bottom).and(room)
    }
    for (part in shape.flatten()) when (part) {
        is Disc ->
            add(
                part.x - part.radius,
                part.y - part.radius,
                part.x + part.radius,
                part.y + part.radius,
            )
        is Polygon ->
            for (i in part.corners.indices step 2) {
                val x = part.corners[i]
                val y = part.corners[i + 1]
                add(x, y, x, y)
            }
    }
    return room ?: Rect.Zero
}

/** The room that both take up. */
internal fun Rect.and(other: Rect?) =
    if (other == null) this
    else
        Rect(
            minOf(left, other.left),
            minOf(top, other.top),
            maxOf(right, other.right),
            maxOf(bottom, other.bottom),
        )

private fun distance(x: Float, y: Float, ax: Float, ay: Float, bx: Float, by: Float): Float {
    val dx = bx - ax
    val dy = by - ay
    val square = dx * dx + dy * dy
    val t = if (square == 0f) 0f else (((x - ax) * dx + (y - ay) * dy) / square).coerceIn(0f, 1f)
    return hypot(x - ax - t * dx, y - ay - t * dy)
}

private fun cross(
    ax: Float,
    ay: Float,
    bx: Float,
    by: Float,
    cx: Float,
    cy: Float,
    dx: Float,
    dy: Float,
): Boolean {
    fun side(px: Float, py: Float, qx: Float, qy: Float, x: Float, y: Float) =
        (qx - px) * (y - py) - (qy - py) * (x - px) > 0
    return side(ax, ay, bx, by, cx, cy) != side(ax, ay, bx, by, dx, dy) &&
        side(cx, cy, dx, dy, ax, ay) != side(cx, cy, dx, dy, bx, by)
}

/** How far apart two straight lines are. */
private fun gap(
    ax: Float,
    ay: Float,
    bx: Float,
    by: Float,
    cx: Float,
    cy: Float,
    dx: Float,
    dy: Float,
) =
    if (cross(ax, ay, bx, by, cx, cy, dx, dy)) 0f
    else
        minOf(
            minOf(distance(ax, ay, cx, cy, dx, dy), distance(bx, by, cx, cy, dx, dy)),
            minOf(distance(cx, cy, ax, ay, bx, by), distance(dx, dy, ax, ay, bx, by)),
        )

/** Whether the way from [ax], [ay] to [bx], [by] comes as close to the ink as [reach]. */
internal fun InkStroke.isNear(ax: Float, ay: Float, bx: Float, by: Float, reach: Float): Boolean {
    val way = Rect(minOf(ax, bx), minOf(ay, by), maxOf(ax, bx), maxOf(ay, by)).inflate(reach)
    if (!touches(bounds, way)) return false
    if (count == 1) return distance(points[0], points[1], ax, ay, bx, by) <= reach + reach(0)
    for (i in 0 until count - 1) {
        val near = reach + maxOf(reach(i), reach(i + 1))
        val x = points[2 * i]
        val y = points[2 * i + 1]
        if (gap(ax, ay, bx, by, x, y, points[2 * i + 2], points[2 * i + 3]) <= near) return true
    }
    return false
}

private fun touches(one: Rect, other: Rect) =
    one.left <= other.right &&
        other.left <= one.right &&
        one.top <= other.bottom &&
        other.top <= one.bottom

/** Whether any of the ink lies in [area]. */
internal fun InkStroke.isIn(area: Rect): Boolean {
    if (!touches(bounds, area)) return false
    if (area.contains(bounds.topLeft) && area.contains(bounds.bottomRight)) return true
    val (left, top, right, bottom) = area
    for (i in 0 until maxOf(1, count - 1)) {
        val x = points[2 * i]
        val y = points[2 * i + 1]
        if (x in left..right && y in top..bottom) return true
        val next = minOf(i + 1, count - 1)
        val toX = points[2 * next]
        val toY = points[2 * next + 1]
        val near = maxOf(reach(i), reach(next))
        val sides =
            minOf(
                minOf(
                    gap(x, y, toX, toY, left, top, right, top),
                    gap(x, y, toX, toY, right, top, right, bottom),
                ),
                minOf(
                    gap(x, y, toX, toY, right, bottom, left, bottom),
                    gap(x, y, toX, toY, left, bottom, left, top),
                ),
            )
        if (sides <= near) return true
    }
    return false
}
