package dev.openkeep.android

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Rect
import android.os.Bundle
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.view.View.MeasureSpec.EXACTLY
import android.view.View.MeasureSpec.UNSPECIFIED
import android.view.View.MeasureSpec.makeMeasureSpec
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.animation.DecelerateInterpolator
import android.widget.EdgeEffect
import android.widget.OverScroller
import android.widget.ScrollView
import androidx.core.animation.doOnEnd
import androidx.core.view.children
import androidx.core.view.isGone
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * A column of rows that scrolls: the text of an open note. Only the rows around the screen have
 * views. After a change the rows that stay glide from where they were to their new places, which
 * they take at once for touches. It measures, scrolls and moves the way the reference's list does.
 */
internal class RowList(context: Context, attrs: AttributeSet?) : ViewGroup(context, attrs) {
    /** What a row shows. It is the same row as one shown before when their keys are equal. */
    abstract class Row(val key: Any) {
        /** Rows of one kind can take over each other's views. */
        open val kind: Any
            get() = javaClass

        /** Whether it fades where it is when it goes; other rows vanish at once. */
        open val fades
            get() = false

        abstract fun create(parent: ViewGroup): View

        /** Shows the row in [view], which may show what the row was until now. */
        abstract fun bind(view: View)

        /** Ends what [bind] began: the view goes away or to another row. */
        open fun clear(view: View) = Unit
    }

    private class Slot(var row: Row) : LayoutParams(MATCH_PARENT, WRAP_CONTENT) {
        var leaving = false
        /** Where the row was before a change whose layout is still to come. */
        var from: Int? = null
        /** How far from its place the row is when it starts to glide. */
        var offset = 0
    }

    private val config = ViewConfiguration.get(context)
    private val scroller = OverScroller(context)
    private val head = EdgeEffect(context)
    private val foot = EdgeEffect(context)
    private val glide =
        ValueAnimator.ofFloat(1f, 0f).apply {
            interpolator = DecelerateInterpolator()
            duration = GLIDE_MS
            addUpdateListener { invalidate() }
            doOnEnd { children.forEach { it.slot.offset = 0 } }
        }

    init {
        // For the glow or the stretch at its ends.
        setWillNotDraw(false)
    }

    private var rows = emptyList<Row>()
    private val heights = HashMap<Any, Int>()
    private var tops = IntArray(0)

    /** How many rows, from the first one on, have a known height. */
    private var known = 0
    private var inner = -1
    private val spare = HashMap<Any, ArrayDeque<View>>()

    /** Whether rows are being given views, when nothing may scroll. */
    private var filling = false
    private var dragging = false

    /** 1 after scrolling down and -1 after scrolling up: the side that needs rows in advance. */
    private var heading = 0
    private var remembered: Bundle? = null

    /** What the list scrolls to have in sight, for as long as it is on its way there. */
    private var aim: Rect? = null

    /** The key of a row that has a view wherever the list is, in place of the one written in. */
    var held: Any? = null

    /** Called after the rows moved: scrolled, or laid out anew. */
    var onMove: () -> Unit = {}

    /** Whether the rows are out of sight. As they go, Keep's scrollbar comes up once more. */
    var bare = false
        set(on) {
            field = on
            if (on) awakenScrollBars() else invalidate()
        }

    private val View.slot
        get() = layoutParams as Slot

    /** How much of the rows is in sight at once. */
    val room
        get() = height - paddingTop - paddingBottom

    /** How tall all the rows are together, going by the known ones. */
    private val range
        get() = if (known == 0) 0 else (tops[known].toLong() * rows.size / known).toInt()

    /** The view of the row [key], while it has one. */
    fun view(key: Any) = children.firstOrNull { !it.slot.leaving && it.slot.row.key == key }

    /** The row that [view] is, or is in. */
    fun rowOf(view: View): Row? {
        var child = view
        while (child.parent !== this) child = child.parent as? View ?: return null
        return child.slot.row
    }

    fun indexOf(key: Any) = rows.indexOfFirst { it.key == key }

    /** The top of row [index] from the top of the screen's part of the list. */
    fun topOf(index: Int) = tops[index] - scrollY

    fun heightOf(index: Int) = heights[rows[index].key] ?: 0

    /** Where the last row ends. */
    val end
        get() = paddingTop + range - scrollY

    /** Shows [next]. What changed place glides there, and what is gone fades or vanishes. */
    fun show(next: List<Row>) {
        val fresh = next.associateBy { it.key }
        for (view in children.toList()) {
            val slot = view.slot
            if (slot.leaving) continue
            val row = fresh[slot.row.key]
            val index = indexOf(slot.row.key)
            when {
                row != null -> {
                    if (slot.from == null && index in 0..<known) slot.from = tops[index]
                    slot.row = row
                }
                slot.row.fades -> fade(view)
                else -> drop(view, laying = false)
            }
        }
        rows = next
        heights.keys.retainAll(fresh.keys)
        tops = IntArray(next.size + 1)
        known = 0
        while (known < next.size) {
            val height = heights[next[known].key] ?: break
            tops[known + 1] = tops[known] + height
            known++
        }
        for (view in children) if (!view.slot.leaving) view.slot.row.bind(view)
        requestLayout()
    }

    /** Gives what [show] changed its place at once, for whoever cannot wait for the next frame. */
    fun arrange() {
        if (!isLaidOut || !isLayoutRequested || filling) return
        measure(makeMeasureSpec(width, EXACTLY), makeMeasureSpec(height, EXACTLY))
        layout(left, top, right, bottom)
    }

    /**
     * The view of the row [key], wherever the list is. If the row has none because it is out of
     * sight, it gets one, which stays only if it takes the focus at once.
     */
    fun seek(key: Any): View? {
        arrange()
        view(key)?.let {
            return it
        }
        val index = indexOf(key)
        if (index < 0 || room <= 0) return null
        val before = held
        held = key
        filling = true
        fill(scrollY, scrollY + room, laying = false, through = index)
        filling = false
        held = before
        return view(key)
    }

    private fun fade(view: View) {
        view.slot.leaving = true
        val focusability = (view as? ViewGroup)?.descendantFocusability
        (view as? ViewGroup)?.descendantFocusability = FOCUS_BLOCK_DESCENDANTS
        if (view.hasFocus()) view.clearFocus()
        view
            .animate()
            .alpha(0f)
            .setDuration(GLIDE_MS)
            .withEndAction {
                view.alpha = 1f
                if (focusability != null) view.descendantFocusability = focusability
                drop(view, laying = false)
            }
            .start()
    }

    private fun add(row: Row, laying: Boolean): View {
        val view = spare[row.kind]?.removeLastOrNull() ?: row.create(this)
        if (laying) addViewInLayout(view, childCount, Slot(row), true)
        else addView(view, childCount, Slot(row))
        // Out of the list it forgot which way one reads here, and only a new measure tells it.
        view.forceLayout()
        row.bind(view)
        return view
    }

    private fun drop(view: View, laying: Boolean) {
        val row = view.slot.row
        view.slot.leaving = true
        row.clear(view)
        if (view.hasFocus()) view.clearFocus()
        if (laying) removeViewInLayout(view) else removeView(view)
        spare.getOrPut(row.kind) { ArrayDeque() }.let { if (it.size < SPARE_MAX) it.add(view) }
    }

    private fun measure(row: Row, view: View) {
        view.measure(makeMeasureSpec(inner, EXACTLY), makeMeasureSpec(0, UNSPECIFIED))
        heights[row.key] = if (view.isGone) 0 else view.measuredHeight
    }

    /**
     * Gives views to the rows from [top] to [bottom] and takes them from the others, but never from
     * the one that is [held] or being written in. Rows up to [through] get at least a height.
     */
    private fun fill(top: Int, bottom: Int, laying: Boolean, through: Int = -1) {
        val ahead = (bottom - top) / 2
        val from = if (heading < 0) top - ahead else top
        val to = if (heading > 0) bottom + ahead else bottom
        val views = children.filterNot { it.slot.leaving }.associateBy { it.slot.row.key }
        val held =
            rows.indexOfLast {
                if (this.held != null) it.key == this.held else views[it.key]?.hasFocus() == true
            }
        known = 0
        for ((index, row) in rows.withIndex()) {
            val start = tops[index]
            var view = views[row.key]
            // Where a row begins is unknown when one before it has no height.
            if ((start >= to || known < index) && index > held && index > through) {
                if (view != null) drop(view, laying)
                val height = heights[row.key]
                if (height != null && known == index) {
                    tops[index + 1] = start + height
                    known++
                }
                continue
            }
            if (row.key !in heights || laying && view != null) {
                view = view ?: add(row, laying)
                measure(row, view)
            }
            var end = start + heights.getValue(row.key)
            if (index == held || start < to && (end > from || end == start && start == from)) {
                if (view == null) {
                    view = add(row, laying)
                    measure(row, view)
                    end = start + heights.getValue(row.key)
                }
            } else if (view != null) drop(view, laying)
            tops[index + 1] = end
            known++
        }
    }

    /** Fills the list as it is when scrolled to [wanted]. Answers how far it can scroll there. */
    private fun fillAt(wanted: Int, height: Int, laying: Boolean): Int {
        val end = if (known == rows.size) range - height else Int.MAX_VALUE
        val y = minOf(wanted, end).coerceAtLeast(0)
        if (y != scrollY) heading = if (y > scrollY) 1 else -1
        fill(y, y + height, laying)
        val most = minOf(y, range - height).coerceAtLeast(0)
        if (most != y) fill(most, most + height, laying)
        return most
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec) - paddingLeft - paddingRight
        val height = MeasureSpec.getSize(heightMeasureSpec) - paddingTop - paddingBottom
        if (width != inner) heights.clear()
        inner = width
        filling = true
        var y = scrollY
        remembered
            ?.takeIf { rows.isNotEmpty() }
            ?.let { place ->
                remembered = null
                val index = place.getInt(ROW).coerceAtMost(rows.lastIndex)
                fill(0, 0, laying = true, through = index)
                // The row may be taller or shorter by now, as after the screen has been turned.
                val before = place.getInt(HEIGHT)
                val into = place.getInt(INTO)
                val scale = if (before > 0) heightOf(index) / before.toFloat() else 1f
                y = tops[index] + (into * scale).roundToInt()
            }
        val to = fillAt(y, height, laying = true)
        super.scrollTo(scrollX, to)
        filling = false
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        val rest = glide.animatedValue as Float
        var moves = false
        for (view in children) {
            val slot = view.slot
            if (slot.leaving) continue
            val index = indexOf(slot.row.key)
            slot.from?.let {
                slot.offset = (slot.offset * rest).roundToInt() + it - tops[index]
                slot.from = null
                moves = true
            }
            val y = paddingTop + tops[index]
            view.layout(paddingLeft, y, paddingLeft + inner, y + heightOf(index))
        }
        if (moves) glide.start()
        onMove()
    }

    /** What to remember to find this place again. */
    fun place() =
        Bundle().apply {
            val index = (0..<known).firstOrNull { scrollY < tops[it + 1] } ?: return@apply
            putInt(ROW, index)
            putInt(INTO, scrollY - tops[index])
            putInt(HEIGHT, heightOf(index))
        }

    /** Goes back to a [place] once the rows are there. */
    fun restore(place: Bundle?) {
        remembered = place?.takeIf { it.containsKey(ROW) }
    }

    override fun dispatchDraw(canvas: Canvas) {
        if (!bare) super.dispatchDraw(canvas)
    }

    override fun drawChild(canvas: Canvas, child: View, drawingTime: Long): Boolean {
        val offset = child.slot.offset
        if (offset == 0) return super.drawChild(canvas, child, drawingTime)
        val saved = canvas.save()
        canvas.translate(0f, offset * glide.animatedValue as Float)
        return super.drawChild(canvas, child, drawingTime).also { canvas.restoreToCount(saved) }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val width = width.toFloat()
        fun edge(effect: EdgeEffect, turn: Canvas.() -> Unit) {
            if (effect.isFinished) return
            effect.setSize(getWidth(), height)
            val saved = canvas.save()
            canvas.turn()
            if (effect.draw(canvas)) postInvalidateOnAnimation()
            canvas.restoreToCount(saved)
        }
        edge(head) { translate(0f, scrollY.toFloat()) }
        edge(foot) {
            translate(-width, (scrollY + height).toFloat())
            rotate(180f, width, 0f)
        }
    }

    override fun scrollTo(x: Int, y: Int) {
        if (room <= 0) return
        filling = true
        val to = fillAt(y, room, laying = false)
        filling = false
        super.scrollTo(x, to)
        onMove()
    }

    private fun halt() {
        scroller.forceFinished(true)
        aim = null
    }

    override fun computeScroll() {
        if (!scroller.computeScrollOffset()) return
        val wanted = scroller.currY
        scrollTo(0, wanted)
        if (scrollY != wanted) {
            // It ran into an end.
            (if (scrollY < wanted) foot else head).onAbsorb(scroller.currVelocity.toInt())
            halt()
        }
        postInvalidateOnAnimation()
    }

    override fun computeVerticalScrollExtent() = room

    override fun computeVerticalScrollOffset() = scrollY

    override fun computeVerticalScrollRange() = range

    private val gestures =
        GestureDetector(
                context,
                object : GestureDetector.SimpleOnGestureListener() {
                    override fun onScroll(
                        down: MotionEvent?,
                        now: MotionEvent,
                        dx: Float,
                        dy: Float,
                    ): Boolean {
                        if (!dragging) {
                            if (down != null) dragging = down.pulls(now)
                            return false
                        }
                        pull(now, dy)
                        return true
                    }

                    override fun onFling(
                        down: MotionEvent?,
                        up: MotionEvent,
                        vx: Float,
                        vy: Float,
                    ): Boolean {
                        if (abs(vy) < config.scaledMinimumFlingVelocity) return false
                        if (!dragging && down != null && down.strays(up)) return false
                        halt()
                        val speed = -vy.toInt()
                        if (if (speed <= 0) scrollY > 0 else scrollY < range - room) {
                            val ends = Int.MIN_VALUE to Int.MAX_VALUE
                            scroller.fling(0, scrollY, 0, speed, 0, 0, ends.first, ends.second)
                            postInvalidateOnAnimation()
                        }
                        return true
                    }
                },
            )
            .apply {
                setIsLongpressEnabled(false)
                setOnDoubleTapListener(null)
            }

    /** Whether the finger has gone far enough up or down since, and more so than sideways. */
    private fun MotionEvent.pulls(now: MotionEvent): Boolean {
        val far = abs((y - now.y).toInt())
        return far >= config.scaledTouchSlop && far >= abs(x - now.x)
    }

    private fun MotionEvent.strays(now: MotionEvent) =
        abs(x - now.x).let { it > config.scaledTouchSlop && it > abs(y - now.y) }

    /** Follows the finger, and stretches the list when that would take it past an end. */
    private fun pull(at: MotionEvent, dy: Float) {
        val wanted = scrollY + dy.toInt()
        scrollBy(0, dy.toInt())
        val far = dy / height
        val across = at.x / width
        if (scrollY < wanted) {
            foot.onPull(far, 1 - across)
            if (!head.isFinished) head.onRelease()
        } else if (scrollY > wanted) {
            head.onPull(-far, across)
            if (!foot.isFinished) foot.onRelease()
        }
        if (!head.isFinished || !foot.isFinished) postInvalidateOnAnimation()
    }

    override fun onInterceptTouchEvent(event: MotionEvent) =
        super.onInterceptTouchEvent(event) || !scroller.isFinished || gestures.onTouchEvent(event)

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (!scroller.isFinished) halt()
        gestures.onTouchEvent(event)
        if (event.actionMasked in listOf(MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL)) {
            head.onRelease()
            foot.onRelease()
            dragging = false
        }
        return true
    }

    override fun onGenericMotionEvent(event: MotionEvent): Boolean {
        if (event.action != MotionEvent.ACTION_SCROLL) return false
        val axis =
            when {
                event.isFromSource(InputDevice.SOURCE_CLASS_POINTER) -> MotionEvent.AXIS_VSCROLL
                event.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER) -> MotionEvent.AXIS_SCROLL
                else -> return false
            }
        scrollBy(0, (-event.getAxisValue(axis) * config.scaledVerticalScrollFactor).toInt())
        return false
    }

    override fun shouldDelayChildPressedState() = true

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        // The keyboard may come up while the list is on its way to the line that is to be written.
        val aim = aim
        if (aim != null && !scroller.isFinished) {
            reveal(aim, now = false)
            return
        }
        // As it comes up, the line being written stays in sight.
        val field = findFocus()?.takeIf { it !== this } ?: return
        val caret = Rect().also(field::getFocusedRect)
        offsetDescendantRectToMyCoords(field, caret)
        if (caret.isSeen(oldh)) reveal(caret, now = true)
    }

    override fun requestChildFocus(child: View, focused: View?) {
        if (!filling && focused?.revealOnFocusHint == true) {
            val bounds = Rect().also(child::getDrawingRect)
            offsetDescendantRectToMyCoords(child, bounds)
            if (bounds.height() <= room || !bounds.isSeen(height)) reveal(bounds, now = true)
        }
        super.requestChildFocus(child, focused)
    }

    override fun requestChildRectangleOnScreen(
        child: View,
        rectangle: Rect,
        immediate: Boolean,
    ): Boolean {
        if (filling) return false
        rectangle.offset(child.left - child.scrollX, child.top - child.scrollY)
        return reveal(rectangle, immediate)
    }

    private fun Rect.isSeen(height: Int) = bottom >= scrollY && top <= scrollY + height

    /** Scrolls no farther than it takes to have [bounds] in sight. */
    private fun reveal(bounds: Rect, now: Boolean): Boolean {
        halt()
        val above = bounds.top - scrollY - paddingTop
        val below = bounds.bottom - scrollY - height + paddingBottom
        val by =
            when {
                above > 0 && below > 0 -> minOf(above, below)
                above < 0 && below < 0 -> maxOf(above, below)
                else -> return false
            }
        if (now) scrollBy(0, by)
        else {
            aim = Rect(bounds)
            scroller.startScroll(0, scrollY, 0, by)
            postInvalidateOnAnimation()
        }
        return true
    }

    override fun getAccessibilityClassName(): CharSequence = ScrollView::class.java.name

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        val most = range - room
        if (most <= 0) return
        info.isScrollable = true
        if (scrollY > 0) {
            info.addAction(AccessibilityAction.ACTION_SCROLL_BACKWARD)
            info.addAction(AccessibilityAction.ACTION_SCROLL_UP)
        }
        if (scrollY < most) {
            info.addAction(AccessibilityAction.ACTION_SCROLL_FORWARD)
            info.addAction(AccessibilityAction.ACTION_SCROLL_DOWN)
        }
    }

    override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
        if (super.performAccessibilityAction(action, arguments)) return true
        if (!isEnabled) return false
        when (action) {
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD,
            AccessibilityAction.ACTION_SCROLL_DOWN.id -> scrollBy(0, room)
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD,
            AccessibilityAction.ACTION_SCROLL_UP.id -> scrollBy(0, -room)
            else -> return false
        }
        return true
    }

    private companion object {
        const val GLIDE_MS = 250L
        const val SPARE_MAX = 30
        const val ROW = "row"
        const val INTO = "into"
        const val HEIGHT = "height"
    }
}
