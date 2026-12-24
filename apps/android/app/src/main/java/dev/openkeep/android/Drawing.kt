package dev.openkeep.android

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/**
 * What a finger can take hold of on the [Frame] around the chosen ink. [across] and [down] say
 * where that is, from the frame's middle to its sides at 1 and −1.
 */
internal enum class Grip(val across: Int, val down: Int) {
    TopLeft(-1, -1),
    Top(0, -1),
    TopRight(1, -1),
    Right(1, 0),
    BottomRight(1, 1),
    Bottom(0, 1),
    BottomLeft(-1, 1),
    Left(-1, 0),
    /** The circle above the frame, which turns it. */
    Turn(0, -1),
    /** The middle, and all around it where none of the others is near. */
    Move(0, 0);

    companion object {
        /** Those with a square of their own. */
        val squares = entries - Turn - Move
    }
}

/** The frame around the chosen ink, in units of the page. It turns along with the ink. */
internal class Frame(
    private val x: Float,
    private val y: Float,
    private val width: Float,
    private val height: Float,
    val angle: Double = 0.0,
) {
    constructor(room: Rect) : this(room.center.x, room.center.y, room.width, room.height)

    val center
        get() = Offset(x, y)

    /** The place that lies this far from the middle along the sides of the frame. */
    private fun place(across: Float, down: Float) =
        Offset(
            x + (across * cos(angle) - down * sin(angle)).toFloat(),
            y + (across * sin(angle) + down * cos(angle)).toFloat(),
        )

    /** Where [grip] is on a screen that shows a dp as [dp] units of the page. */
    fun place(grip: Grip, dp: Float) =
        place(
            grip.across * width / 2,
            grip.down * height / 2 - if (grip == Grip.Turn) TURN_ABOVE * dp else 0f,
        )

    /** Where a place on the page lies in the frame, from its middle and along its sides. */
    private fun within(at: Offset): Offset {
        val dx = at.x - x
        val dy = at.y - y
        return Offset(
            (dx * cos(angle) + dy * sin(angle)).toFloat(),
            (dy * cos(angle) - dx * sin(angle)).toFloat(),
        )
    }

    /** What a finger at this place takes hold of; null when it is too far away. */
    fun grip(at: Offset, dp: Float): Grip? {
        val nearest = Grip.entries.minBy { (place(it, dp) - at).getDistance() }
        if ((place(nearest, dp) - at).getDistance() <= GRIP_REACH * dp) return nearest
        val inside = within(at)
        val outside =
            hypot(
                (abs(inside.x) - width / 2).coerceAtLeast(0f),
                (abs(inside.y) - height / 2).coerceAtLeast(0f),
            )
        return Grip.Move.takeIf { outside <= MOVE_REACH * dp }
    }

    /**
     * What becomes of the ink when a finger that took hold of [grip] at [from] gets to [to]. The
     * squares follow the finger, and the ink keeps its proportions. It grows [most] times at the
     * most.
     */
    fun pull(grip: Grip, from: Offset, to: Offset, dp: Float, most: Float = Float.MAX_VALUE): Turn {
        if (grip == Grip.Move) return Turn.move(to.x - from.x, to.y - from.y)
        if (grip == Grip.Turn) {
            if (to == center) return Turn.None
            val angle = atan2(to.y - y, to.x - x).toDouble() + PI / 2 - this.angle
            return Turn.around(x, y, angle = angle)
        }
        val at = within(to)
        val sideways = grip.across * at.x / width + .5f
        val upright = grip.down * at.y / height + .5f
        val scale =
            when {
                grip.down == 0 -> sideways
                grip.across == 0 -> upright
                else -> minOf(sideways, upright)
            }
        // What lies across from the finger stays where it is.
        val fixed = place(-grip.across * width / 2, -grip.down * height / 2)
        return Turn.around(fixed.x, fixed.y, scale.coerceIn(smallest(dp), most))
    }

    /** What two fingers do that were at [one] and [other] and get to [nextOne] and [nextOther]. */
    fun pull(
        one: Offset,
        other: Offset,
        nextOne: Offset,
        nextOther: Offset,
        dp: Float,
        most: Float = Float.MAX_VALUE,
    ): Turn {
        val before = other - one
        val after = nextOther - nextOne
        if (before.getDistance() == 0f) return Turn.None
        val scale = after.getDistance() / before.getDistance()
        val angle = atan2(after.y, after.x) - atan2(before.y, before.x)
        val from = (one + other) / 2f
        val to = (nextOne + nextOther) / 2f
        return Turn.around(
            from.x,
            from.y,
            scale.coerceIn(smallest(dp), most),
            angle.toDouble(),
            to.x - from.x,
            to.y - from.y,
        )
    }

    /** How small the ink may get. What is thin to begin with only grows. */
    private fun smallest(dp: Float) = minOf(1f, SIDE_MIN * dp / minOf(width, height))

    fun turned(by: Turn) =
        Frame(by.x(x, y), by.y(x, y), width * by.scale, height * by.scale, angle + by.angle)

    companion object {
        /** All in dp, as measured in Keep. */
        const val TURN_ABOVE = 30f
        private const val GRIP_REACH = 50f
        private const val MOVE_REACH = 58f
        private const val SIDE_MIN = 25f
    }
}

/**
 * A drawing that is open: its [page], what is chosen on it, and the way back and forth. It knows
 * nothing of the screen that shows it, which goes when the device is turned.
 */
internal class Drawing(page: DrawingPage) {
    /** The strokes and the height of the page at some moment. */
    private class Moment(val strokes: List<InkStroke>, val height: Int)

    /** How high the screen is for a page as wide as it. */
    private var ratio = page.height.toFloat() / page.width

    var page = page
        private set

    /** The page as it was when it was last kept, and how much of it a screen held then. */
    private var kept = page
    private var held: Float? = null

    private val past = ArrayDeque<Moment>()
    private val future = ArrayDeque<Moment>()

    /** The keys of the chosen strokes, and the frame around them. */
    var chosen = emptySet<Int>()
        private set

    var frame: Frame? = null
        private set

    /** Runs whenever something about the drawing is different. */
    var changed: () -> Unit = {}

    /** Runs when the page has got longer. */
    var longer: (from: Int) -> Unit = {}

    val screenful
        get() = page.width * ratio

    val canUndo
        get() = past.isNotEmpty()

    val canRedo
        get() = future.isNotEmpty()

    val isEmpty
        get() = page.strokes.isEmpty()

    /** Whether there is anything new since [keep], or its picture would show another part of it. */
    val isNew
        get() =
            page.strokes !== kept.strokes ||
                page.grid != kept.grid ||
                held?.let { page.excerpt(it) != page.excerpt(screenful) } == true

    /** Notes that [page] is safe, with a picture for a screen that holds [screenful] of it. */
    fun keep(page: DrawingPage, screenful: Float = this.screenful) {
        kept = page
        held = screenful
    }

    /**
     * Fits the page to a new screen that is [ratio] as high as it is wide. As in the reference,
     * whatever was chosen on the one before is let go.
     */
    fun fit(ratio: Float) {
        chooseNone()
        this.ratio = ratio
        if (isEmpty) return
        val before = page
        page = page.grown(page.strokes, screenful)
        if (kept === before) kept = page
    }

    private fun moment() = Moment(page.strokes, page.height)

    private fun change(strokes: List<InkStroke>, height: Int = page.height) {
        past.addLast(moment())
        if (past.size > STEPS_MAX) past.removeFirst()
        future.clear()
        show(strokes, height, page.strokes)
    }

    private fun show(strokes: List<InkStroke>, height: Int, before: List<InkStroke>) {
        val from = page.height
        val next = page.with(strokes = strokes, height = height)
        page = if (strokes.isEmpty()) next else next.grown(before, screenful)
        val there = strokes.mapTo(HashSet()) { it.key }
        choose(chosen.filterTo(LinkedHashSet()) { it in there })
        if (page.height > from) longer(from)
    }

    private fun choose(keys: Set<Int>) {
        chosen = keys
        val room = DrawingPage.room(page.strokes.filter { it.key in keys })
        frame = room?.let(::Frame)
        changed()
    }

    /** Adds [stroke], unless the page is full. */
    fun add(stroke: InkStroke) {
        if (page.strokes.size < STROKES_MAX) change(page.strokes + stroke) else changed()
    }

    /** Takes away the strokes with these keys. */
    fun erase(keys: Set<Int>) {
        if (keys.isNotEmpty()) change(page.strokes.filterNot { it.key in keys })
    }

    /** Takes away the uppermost stroke within [reach] of a place, if any. */
    fun erase(at: Offset, reach: Float) = erase(listOfNotNull(touched(at, reach)?.key).toSet())

    /** Takes away everything. A long page is as short as at first again. */
    fun clear() {
        if (isEmpty) return
        val height = if (page.photo != null) page.height else screenful.side()
        change(emptyList(), height)
    }

    fun print(grid: Grid) {
        page = page.with(grid = grid)
        changed()
    }

    /** Chooses the strokes of which some part lies in [area]. */
    fun choose(area: Rect) =
        choose(page.strokes.filter { it.isIn(area) }.mapTo(HashSet()) { it.key })

    /** Chooses the uppermost stroke within [reach] of a place, if any. */
    fun choose(at: Offset, reach: Float) =
        choose(listOfNotNull(touched(at, reach)).mapTo(HashSet()) { it.key })

    fun chooseNone() {
        if (chosen.isNotEmpty()) choose(emptySet<Int>())
    }

    private fun touched(at: Offset, reach: Float) =
        page.strokes.lastOrNull { it.isNear(at.x, at.y, at.x, at.y, reach) }

    /** Moves, turns and scales what is chosen. The ink stays as thin as the server allows. */
    fun turn(by: Turn) {
        if (by === Turn.None || chosen.isEmpty()) return
        val turned = frame?.turned(by)
        change(page.strokes.map { if (it.key in chosen) it.turned(by) else it })
        frame = turned
        changed()
    }

    /** The largest scale at which all that is chosen can still be kept. */
    val largest: Float
        get() {
            val widest =
                page.strokes
                    .filter { it.key in chosen }
                    .maxOfOrNull { stroke -> stroke.widths?.maxOrNull() ?: stroke.size }
            return if (widest == null) 1f else maxOf(1f, InkStroke.WIDEST / widest)
        }

    fun undo() = go(past, future)

    fun redo() = go(future, past)

    private fun go(from: ArrayDeque<Moment>, to: ArrayDeque<Moment>) {
        val next = from.removeLastOrNull() ?: return
        to.addLast(moment())
        // A page that has got longer stays so.
        show(next.strokes, maxOf(next.height, page.height), next.strokes)
    }

    private companion object {
        const val STEPS_MAX = 500
    }
}
