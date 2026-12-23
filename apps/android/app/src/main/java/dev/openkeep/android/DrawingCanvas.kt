package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.annotation.ColorInt
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.core.graphics.withScale

/**
 * What a view of [width] x [height] px shows of a page: [x], [y] is in its top left corner, and a
 * unit of the page is [zoom] px.
 */
internal class Camera(
    val width: Int,
    val height: Int,
    val x: Float,
    val y: Float,
    val zoom: Float,
) {
    /** The place on the page that shows at [at] px. */
    fun page(at: Offset) = Offset(x + at.x / zoom, y + at.y / zoom)

    /** Where a place on the page shows, in px. */
    fun view(at: Offset) = Offset((at.x - x) * zoom, (at.y - y) * zoom)

    /**
     * What shows once fingers have taken what was at [from] to [to] and made it [by] times as
     * large. It stops dead at the edges of the page.
     */
    fun moved(page: DrawingPage, from: Offset, to: Offset, by: Float = 1f): Camera {
        val least = least(page, width, height)
        val next = (zoom * by).coerceIn(least, least * MOST)
        val held = page(from)
        return Camera(
            width,
            height,
            (held.x - to.x / next).coerceIn(0f, maxOf(0f, page.width - width / next)),
            (held.y - to.y / next).coerceIn(0f, maxOf(0f, page.height - height / next)),
            next,
        )
    }

    companion object {
        /** How many times as large as at first a drawing can show. */
        private const val MOST = 10

        /** The zoom at which the page just covers all of the view. */
        private fun least(page: DrawingPage, width: Int, height: Int) =
            maxOf(width.toFloat() / page.width, height.toFloat() / page.height)

        /** What shows at first: the middle of the screenful that has the ink. */
        fun first(drawing: Drawing, width: Int, height: Int): Camera {
            val page = drawing.page
            val zoom = least(page, width, height)
            val top = page.start(drawing.screenful) + (drawing.screenful - height / zoom) / 2
            return Camera(
                width,
                height,
                maxOf(0f, page.width - width / zoom) / 2,
                top.coerceIn(0f, maxOf(0f, page.height - height / zoom)),
                zoom,
            )
        }
    }
}

/**
 * The page of an open drawing, to draw on. What is settled is painted only when that changes; the
 * ink under the finger and what is chosen lie over it on a view of their own.
 */
@SuppressLint("ClickableViewAccessibility")
internal class DrawingCanvas(context: Context, attrs: AttributeSet? = null) :
    FrameLayout(context, attrs) {
    private var open: OpenDrawing? = null

    /** Runs before anything else when a finger comes down. */
    var touched: () -> Unit = {}

    private val density = resources.displayMetrics.density
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val painter = InkPainter()
    private val settled = Settled(context)
    private val live = Live(context)

    /** Strokes that the eraser has just been over. */
    private var erased = emptySet<Int>()

    /** What the fingers are at, and when the first one of them came down. */
    private var doing: Doing? = null
        set(value) {
            field = value
            live.invalidate()
        }

    private var began = 0L

    init {
        for (view in listOf(settled, live)) addView(view, LayoutParams(MATCH_PARENT, MATCH_PARENT))
        settled.setLayerType(View.LAYER_TYPE_HARDWARE, null)
    }

    private val drawing
        get() = open?.drawing

    private val camera
        get() = open?.camera

    /** A dp in units of the page. */
    private val dp
        get() = density / checkNotNull(camera).zoom

    fun show(open: OpenDrawing) {
        this.open = open
        aim()
    }

    /** Has the page show where it showed last, unless that was on another screen. */
    private fun aim() {
        val open = open ?: return
        val drawing = open.drawing ?: return
        if (width == 0 || height == 0) return
        val same = open.camera?.let { it.width == width && it.height == height } == true
        if (!same) open.camera = Camera.first(drawing, width, height)
        refresh()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        stop()
        aim()
    }

    /** Shows the drawing as it is now. */
    fun refresh() {
        drawing?.let { painter.keep(it.page.strokes) }
        settled.invalidate()
        live.invalidate()
    }

    /** Leaves what the fingers are at undone. */
    fun stop() {
        doing?.stop()
        doing = null
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val open = open ?: return false
        if (open.drawing == null || open.camera == null || open.left) return false
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touched()
                requestUnbufferedDispatch(event)
                began = event.eventTime
                doing = begin(event)
            }
            MotionEvent.ACTION_POINTER_DOWN -> {
                val now = doing
                if (now is Travels) now.join(event)
                else if (now != null && event.pointerCount == 2)
                    if (event.eventTime - began <= TOGETHER_MS) {
                        now.stop()
                        doing = beginTogether(event)
                    }
            }
            MotionEvent.ACTION_MOVE -> doing?.move(event)
            MotionEvent.ACTION_POINTER_UP -> if (doing?.leave(event) == false) doing = null
            MotionEvent.ACTION_UP -> {
                val now = doing
                now?.move(event)
                doing = null
                now?.end(event)
            }
            MotionEvent.ACTION_CANCEL -> stop()
        }
        return true
    }

    /** What one finger, or a pen, does with the tool in hand. */
    private fun begin(event: MotionEvent): Doing {
        val drawing = checkNotNull(drawing)
        val tools = checkNotNull(open).tools
        val erases = event.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER
        val tool = if (erases) Tool.Erase else tools.tool
        if (tool == Tool.Select) {
            val at = checkNotNull(camera).page(event.at(0))
            val frame = drawing.frame
            val grip = frame?.grip(at, dp)
            if (frame != null && grip != null) return Pulls(event, frame, grip)
            drawing.chooseNone()
            return Chooses(event)
        }
        drawing.chooseNone()
        return if (tool == Tool.Erase) Erases(event) else Inks(event, tool, tools[tool])
    }

    /** What two fingers do that came down as good as together. */
    private fun beginTogether(event: MotionEvent): Doing {
        val drawing = checkNotNull(drawing)
        val camera = checkNotNull(camera)
        val frame = drawing.frame
        val held = frame != null && (0..1).all { frame.grip(camera.page(event.at(it)), dp) != null }
        if (frame != null && held) return PullsTogether(event, frame)
        drawing.chooseNone()
        return Travels(event)
    }

    private fun MotionEvent.at(index: Int) = Offset(getX(index), getY(index))

    /** Something that fingers do from the time they come down until they are gone. */
    private abstract inner class Doing(event: MotionEvent) {
        /** The finger that does it. */
        protected val finger = event.getPointerId(event.actionIndex)
        protected val from = event.at(event.actionIndex)

        /** Whether the finger has come far enough to tell it from one that stays in its place. */
        protected var moves = false

        /** Follows the finger through all the places it was in since the last time. */
        open fun move(event: MotionEvent) {
            val index = event.findPointerIndex(finger)
            if (index < 0) return
            for (i in 0 until event.historySize) follow(
                Offset(event.getHistoricalX(index, i), event.getHistoricalY(index, i)),
                event.getHistoricalEventTime(i),
            )
            follow(event.at(index), event.eventTime)
            live.invalidate()
        }

        private fun follow(to: Offset, time: Long) {
            if (!moves && (to - from).getDistance() > slop) moves = true
            go(to, time)
        }

        protected abstract fun go(to: Offset, time: Long)

        /** A finger goes, but not the last one. Answers whether the others go on. */
        open fun leave(event: MotionEvent): Boolean {
            if (event.getPointerId(event.actionIndex) != finger) return true
            move(event)
            end(event)
            return false
        }

        /** The last finger is gone. */
        abstract fun end(event: MotionEvent)

        /** It is as if this had never begun. */
        open fun stop() {}

        /** Paints what is not settled yet, in units of the page. */
        open fun paint(canvas: Canvas) {}
    }

    private inner class Inks(event: MotionEvent, tool: Tool, look: InkLook) : Doing(event) {
        private val view = checkNotNull(camera)
        private var last = view.page(from)
        private var time = event.eventTime
        private val inking: Inking

        init {
            val page = checkNotNull(drawing).page
            inking =
                Inking(
                    tool,
                    look.color.color,
                    look.size.on(page.width.toFloat(), width.toFloat(), density),
                    last.x,
                    last.y,
                    time,
                    pace = view.zoom * 96 / (density * 160) / 1000.0,
                    gap = maxOf(FINEST, FINE_PX / view.zoom),
                )
        }

        override fun go(to: Offset, time: Long) {
            last = view.page(to)
            this.time = time
            inking.move(last.x, last.y, time)
        }

        override fun end(event: MotionEvent) {
            checkNotNull(drawing).add(inking.end(last.x, last.y, time))
        }

        override fun paint(canvas: Canvas) = painter.passing(canvas, inking.shown())
    }

    /** Takes whole strokes away: all that a swipe goes over, or the uppermost one at a tap. */
    private inner class Erases(event: MotionEvent) : Doing(event) {
        private val view = checkNotNull(camera)
        private var last = view.page(from)
        private val gone = LinkedHashSet<Int>()

        override fun go(to: Offset, time: Long) {
            if (!moves) return
            val next = view.page(to)
            val drawing = checkNotNull(drawing)
            val reach = SWIPE_REACH * dp
            val met =
                drawing.page.strokes.filter {
                    it.key !in gone && it.isNear(last.x, last.y, next.x, next.y, reach)
                }
            last = next
            if (met.isEmpty()) return
            met.mapTo(gone) { it.key }
            erased = gone
            settled.invalidate()
        }

        override fun end(event: MotionEvent) {
            erased = emptySet()
            val drawing = checkNotNull(drawing)
            if (moves) drawing.erase(gone) else drawing.erase(view.page(from), TAP_REACH * dp)
        }

        override fun stop() {
            erased = emptySet()
            settled.invalidate()
        }
    }

    /** Chooses what a rectangle meets, or the uppermost stroke at a tap. */
    private inner class Chooses(event: MotionEvent) : Doing(event) {
        private val view = checkNotNull(camera)
        private var to = from

        override fun go(to: Offset, time: Long) {
            this.to = to
        }

        private val area
            get() =
                Rect(
                    minOf(from.x, to.x),
                    minOf(from.y, to.y),
                    maxOf(from.x, to.x),
                    maxOf(from.y, to.y),
                )

        override fun end(event: MotionEvent) {
            val drawing = checkNotNull(drawing)
            if (moves) drawing.choose(Rect(view.page(area.topLeft), view.page(area.bottomRight)))
            else drawing.choose(view.page(from), TAP_REACH * dp)
        }

        override fun paint(canvas: Canvas) {
            if (moves) live.rectangle(canvas, area)
        }
    }

    /** What is chosen as it shows while fingers move, turn or scale it. */
    private interface Turning {
        val turn: Turn
    }

    private inner class Pulls(
        event: MotionEvent,
        private val frame: Frame,
        private val grip: Grip,
    ) : Doing(event), Turning {
        private val view = checkNotNull(camera)
        override var turn = Turn.None
            private set

        override fun go(to: Offset, time: Long) {
            if (moves)
                turn =
                    frame.pull(
                        grip,
                        view.page(from),
                        view.page(to),
                        dp,
                        checkNotNull(drawing).largest,
                    )
        }

        override fun end(event: MotionEvent) = checkNotNull(drawing).turn(turn)
    }

    private inner class PullsTogether(event: MotionEvent, private val frame: Frame) :
        Doing(event), Turning {
        private val view = checkNotNull(camera)
        private val fingers = List(2, event::getPointerId)
        private val before = List(2) { view.page(event.at(it)) }
        override var turn = Turn.None
            private set

        override fun move(event: MotionEvent) {
            val indices = fingers.map(event::findPointerIndex)
            if (indices.any { it < 0 }) return
            val (one, other) = indices.map { view.page(event.at(it)) }
            turn = frame.pull(before[0], before[1], one, other, dp, checkNotNull(drawing).largest)
            live.invalidate()
        }

        override fun go(to: Offset, time: Long) {}

        override fun leave(event: MotionEvent): Boolean {
            if (event.getPointerId(event.actionIndex) !in fingers) return true
            move(event)
            end(event)
            return false
        }

        override fun end(event: MotionEvent) = checkNotNull(drawing).turn(turn)
    }

    /** Moves the page along with one or two fingers, and scales it with two. */
    private inner class Travels(event: MotionEvent) : Doing(event) {
        private var fingers = List(minOf(2, event.pointerCount), event::getPointerId)
        private var before = fingers.map { event.at(event.findPointerIndex(it)) }

        fun join(event: MotionEvent) {
            if (fingers.size < 2) hold(event, fingers + event.getPointerId(event.actionIndex))
        }

        private fun hold(event: MotionEvent, next: List<Int>) {
            fingers = next
            before = next.map { event.at(event.findPointerIndex(it)) }
        }

        override fun move(event: MotionEvent) {
            val open = checkNotNull(open)
            val after = fingers.map { event.at(event.findPointerIndex(it)) }
            val scale =
                if (after.size < 2) 1f
                else {
                    val apart = (before[1] - before[0]).getDistance()
                    if (apart > 0) (after[1] - after[0]).getDistance() / apart else 1f
                }
            val page = checkNotNull(open.drawing).page
            val camera = checkNotNull(open.camera)
            open.camera = camera.moved(page, middle(before), middle(after), scale)
            before = after
            settled.invalidate()
            live.invalidate()
        }

        private fun middle(places: List<Offset>) =
            places.fold(Offset.Zero) { sum, place -> sum + place } / places.size.toFloat()

        override fun go(to: Offset, time: Long) {}

        override fun leave(event: MotionEvent): Boolean {
            val gone = event.getPointerId(event.actionIndex)
            if (gone !in fingers) return true
            move(event)
            // The finger that stays goes on by itself, or with another one that is there.
            val others = List(event.pointerCount, event::getPointerId) - gone
            hold(event, (fingers - gone).plus(others - fingers.toSet()).take(2))
            return true
        }

        override fun end(event: MotionEvent) {}
    }

    /** The paper with all the ink that nobody is at. */
    private inner class Settled(context: Context) : View(context) {
        private val edge = Paint()
        private val seen = RectF()

        override fun onDraw(canvas: Canvas) {
            canvas.drawColor(AROUND)
            val drawing = drawing ?: return
            val camera = camera ?: return
            val page = drawing.page
            seen.set(0f, 0f, width / camera.zoom, height / camera.zoom)
            seen.offset(camera.x, camera.y)
            canvas.withScale(camera.zoom, camera.zoom) {
                translate(-camera.x, -camera.y)
                painter.paper(this, page, open?.photo)
            }
            shade(canvas, camera, page)
            canvas.scale(camera.zoom, camera.zoom)
            canvas.translate(-camera.x, -camera.y)
            canvas.clipRect(0f, 0f, page.width.toFloat(), page.height.toFloat())
            painter.grid(canvas, page, seen, camera.zoom)
            for (stroke in page.strokes) {
                if (stroke.key in erased || stroke.key in drawing.chosen) continue
                val room = stroke.bounds
                if (seen.intersects(room.left, room.top, room.right, room.bottom))
                    painter.stroke(canvas, stroke)
            }
            if (drawing.chosen.isNotEmpty()) canvas.drawColor(VEIL)
        }

        /** The shadow of the page, of which the first pixel lies on the page itself. */
        private fun shade(canvas: Canvas, camera: Camera, page: DrawingPage) {
            val corner = Offset(page.width.toFloat(), page.height.toFloat())
            val (right, bottom) = camera.view(corner)
            val (left, top) = camera.view(Offset.Zero)
            for ((i, gray) in SIDE_SHADE.withIndex()) {
                edge.color = Color.rgb(gray, gray, gray)
                val x = right - 1 + i
                if (x < width) canvas.drawRect(x, top, x + 1, bottom, edge)
                if (i > 0) canvas.drawRect(left - i, top, left - i + 1, bottom, edge)
            }
            for ((i, gray) in BOTTOM_SHADE.withIndex()) {
                edge.color = Color.rgb(gray, gray, gray)
                val y = bottom - 1 + i
                if (y < height) canvas.drawRect(left, y, right, y + 1, edge)
            }
        }
    }

    /** The ink that is being drawn, and what is chosen with the frame around it. */
    private inner class Live(context: Context) : View(context) {
        private val line = Paint(Paint.ANTI_ALIAS_FLAG)
        private val turned = Matrix()

        override fun onDraw(canvas: Canvas) {
            val drawing = drawing ?: return
            val camera = camera ?: return
            val doing = doing
            if (doing is Chooses) return doing.paint(canvas)
            canvas.save()
            canvas.scale(camera.zoom, camera.zoom)
            canvas.translate(-camera.x, -camera.y)
            canvas.clipRect(0f, 0f, drawing.page.width.toFloat(), drawing.page.height.toFloat())
            doing?.paint(canvas)
            val turn = (doing as? Turning)?.turn ?: Turn.None
            if (drawing.chosen.isNotEmpty()) {
                turned.setValues(turn.matrix)
                canvas.concat(turned)
                for (stroke in drawing.page.strokes) if (stroke.key in drawing.chosen)
                    painter.stroke(canvas, stroke)
            }
            canvas.restore()
            drawing.frame?.let { frame(canvas, camera, it.turned(turn)) }
        }

        fun rectangle(canvas: Canvas, area: Rect) {
            line.style = Paint.Style.FILL
            line.color = MARK and 0xffffff or (77 shl 24)
            canvas.drawRect(area.left, area.top, area.right, area.bottom, line)
            line.style = Paint.Style.STROKE
            line.color = MARK
            line.strokeWidth = density
            val half = density / 2
            canvas.drawRect(
                area.left + half,
                area.top + half,
                area.right - half,
                area.bottom - half,
                line,
            )
        }

        private fun frame(canvas: Canvas, camera: Camera, frame: Frame) {
            val places = Grip.entries.associateWith { camera.view(frame.place(it, dp)) }
            fun at(grip: Grip) = places.getValue(grip)
            val sides =
                listOf(
                    Grip.TopLeft to Grip.TopRight,
                    Grip.TopRight to Grip.BottomRight,
                    Grip.BottomRight to Grip.BottomLeft,
                    Grip.BottomLeft to Grip.TopLeft,
                    Grip.Top to Grip.Turn,
                )
            // Each part has a white rim, which it lays over the parts before it.
            line.style = Paint.Style.FILL
            line.strokeCap = Paint.Cap.SQUARE
            for ((color, wide) in listOf(Color.WHITE to 4 * density, MARK to 2 * density)) {
                line.color = color
                line.strokeWidth = wide
                for ((one, other) in sides) canvas.drawLine(
                    at(one).x,
                    at(one).y,
                    at(other).x,
                    at(other).y,
                    line,
                )
            }
            for (grip in Grip.squares) {
                val (x, y) = at(grip)
                canvas.save()
                canvas.rotate(Math.toDegrees(frame.angle).toFloat(), x, y)
                for ((color, half) in listOf(Color.WHITE to 6 * density, MARK to 5 * density)) {
                    line.color = color
                    canvas.drawRect(x - half, y - half, x + half, y + half, line)
                }
                canvas.restore()
            }
            val (x, y) = at(Grip.Turn)
            for ((color, reach) in listOf(Color.WHITE to 7.5f * density, MARK to 6.5f * density)) {
                line.color = color
                canvas.drawCircle(x, y, reach, line)
            }
        }
    }

    private companion object {
        /** The second of two fingers may be this late. */
        const val TOGETHER_MS = 300L

        /** How far from the ink a tap and a swipe reach, in dp. */
        const val TAP_REACH = 20f
        const val SWIPE_REACH = 10f

        /** Points of a stroke that are closer than this say nothing: in px, and in units. */
        const val FINE_PX = .35f
        const val FINEST = .05f

        @ColorInt const val AROUND = 0xffe6e6e6.toInt()
        @ColorInt const val VEIL = 0x80e6e6e6.toInt()
        @ColorInt const val MARK = 0xff4285f4.toInt()

        /** The grays of the shadow around the page, from the page outwards. */
        val SIDE_SHADE = intArrayOf(199, 207, 214, 219, 224, 226, 229)
        val BOTTOM_SHADE =
            intArrayOf(167, 167, 171, 177, 183, 191, 199, 207, 214, 219, 224, 226, 229)
    }
}
