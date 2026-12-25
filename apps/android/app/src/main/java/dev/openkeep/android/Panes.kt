package dev.openkeep.android

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Application
import android.graphics.Canvas
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Rect
import android.os.Bundle
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.PointerIcon
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowInsets
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.animation.doOnEnd
import androidx.core.content.edit
import androidx.core.graphics.Insets
import androidx.core.view.AccessibilityDelegateCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat.AccessibilityActionCompat
import androidx.core.view.children
import androidx.core.view.isNotEmpty
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.interpolator.view.animation.FastOutSlowInInterpolator
import androidx.lifecycle.AndroidViewModel
import com.google.android.material.R.attr.colorOnSurface
import com.google.android.material.R.attr.colorOutline
import com.google.android.material.R.attr.colorSurfaceBright
import com.google.android.material.R.attr.colorSurfaceContainer
import com.google.android.material.R.attr.colorSurfaceInverse
import kotlin.math.abs
import kotlin.math.roundToInt

/** Where the divider between the board and the open note can rest: at this share of the width. */
internal enum class Snap(val share: Float) {
    /** The note has the window to itself. */
    Note(0f),
    Third(1 / 3f),
    Half(1 / 2f),
    TwoThirds(2 / 3f),

    /** The board has it. */
    Board(1f),
}

/**
 * Where the divider belongs, also after the device is turned. What somebody has [chosen] is kept
 * for the next time. What the app does by itself, say to bring a note into sight, is not.
 */
internal class Divider(app: Application) : AndroidViewModel(app) {
    private val prefs = Account.prefs(app)

    var chosen = Snap.entries.getOrElse(prefs.getInt("divider", -1)) { Snap.Half }
        private set

    var at by mutableStateOf(chosen)
        private set

    /** Whether there were two panes when the window last took shape. */
    private var split: Boolean? = null

    /** Where both panes show. */
    private val between
        get() = chosen.takeUnless { it == Snap.Note } ?: Snap.Half

    fun choose(snap: Snap) {
        chosen = snap
        at = snap
        prefs.edit { putInt("divider", snap.ordinal) }
    }

    /**
     * Follows a window that may have become wide enough for two panes, or no longer is. Answers
     * whether an [open] note stays: one that was out of sight does not come up over the board.
     */
    fun adapt(split: Boolean, open: Boolean): Boolean {
        val before = this.split
        this.split = split
        if (before == split || !open || at != Snap.Board) return true
        if (split) at = Snap.Note
        return split || before == null
    }

    /** Has a note that opens come into sight. */
    fun makeRoom() {
        if (at == Snap.Board) giveAll()
    }

    /** Gives the open note the window to itself. */
    fun giveAll() {
        at = Snap.Note
    }

    /** Has the board come back into sight once no note is open. */
    fun uncover() {
        if (at == Snap.Note) choose(between)
    }

    /** Gives the open note the window to itself, or only its part of it again. */
    fun toggle() {
        if (at == Snap.Note) at = between else giveAll()
    }

    /** Goes one step towards the edge of the board, or [on] towards that of the note. */
    fun step(on: Boolean, open: Boolean) {
        val least = if (open) Snap.Note else Snap.Third
        val next = at.ordinal + if (on) 1 else -1
        val to = Snap.entries[next.coerceIn(least.ordinal, Snap.Board.ordinal)]
        if (to != at) choose(to)
    }
}

/**
 * The [board], and beside it the pane of the open note, for windows that have the room. The divider
 * between the two can be dragged and comes to rest at the nearest [Snap]. Keep has a view of
 * AndroidX for this that is yet to be published; this one measures, moves and fades like it.
 */
@SuppressLint("ViewConstructor")
internal class TwoPanes(
    private val look: BoardContext,
    private val board: ViewGroup,
    private val stage: PaneStage,
) : ViewGroup(look) {
    private val divider = stage.divider
    private val gap = look.pixels(12f)
    private val edge = look.pixels(24f)
    private val slop = ViewConfiguration.get(look).scaledTouchSlop
    private val card = Card(look)
    private val empty: TextView
    private val handle = Handle(look)

    private var wide = look.resources.displayMetrics.widthPixels
    private var edges = Insets.NONE

    /** Where the divider is while it moves, counted from the edge that the board is at. */
    private var moving: Int? = null
    private var motion: ValueAnimator? = null

    /** Where the divider rests, or will once it has moved. */
    private var goal = divider.at

    /** Whether the board leaves some of the window to the note. */
    val shared
        get() = divider.at != Snap.Board

    /** Where a finger touched the handle, which it may be about to drag. */
    private var touched: Float? = null
    private var dragging = false

    /** Takes the snackbars that tell of the open note, or of the last one. */
    val snackbars: ViewGroup

    /** How many columns of cards there are. That changes halfway from one [Snap] to another. */
    var columns = 0
        private set

    /** Runs when there are to be more or fewer [columns]. */
    var regroup: () -> Unit = {}

    private val mirrored
        get() = layoutDirection == LAYOUT_DIRECTION_RTL

    private val at
        get() = moving ?: place(goal)

    init {
        LayoutInflater.from(look).inflate(R.layout.note_pane, card)
        snackbars = card.findViewById(R.id.pane_snackbars)
        empty = card.findViewById(R.id.pane_empty)
        empty.keepType(14f)
        empty.tellEmpty(R.drawable.board_search, look.getString(R.string.pane_empty), look.dark)
        ViewCompat.setOnApplyWindowInsetsListener(empty) { _, insets ->
            empty.updatePadding(bottom = insets.edges.bottom)
            insets
        }
        card.addView(stage, 1)
        setBackgroundColor(look.themeColor(colorSurfaceContainer))
        // What moves out of the board goes on as far as the card.
        clipChildren = false
        addView(board)
        addView(card)
        addView(handle)
        ViewCompat.setAccessibilityDelegate(handle, Steps())
        stage.changed = {
            turn()
            follow()
        }
        board.alpha = if (goal == Snap.Note) 0f else 1f
        follow()
    }

    private fun place(snap: Snap): Int {
        val (start, end) = if (mirrored) edges.right to edges.left else edges.left to edges.right
        return when (snap) {
            Snap.Note -> gap + start
            Snap.Board -> wide - gap - end
            else -> (snap.share * wide).roundToInt()
        }
    }

    private val nearest
        get() =
            Snap.entries.zipWithNext().find { (a, b) -> at < (place(a) + place(b)) / 2 }?.first
                ?: Snap.Board

    override fun dispatchApplyWindowInsets(insets: WindowInsets): WindowInsets {
        val all = WindowInsetsCompat.toWindowInsetsCompat(insets, this)
        val bars = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        val new = all.getInsets(bars)
        if (new != edges) {
            edges = new
            requestLayout()
        }
        // The card keeps clear of all edges but the lowest, and the board of the one beyond it.
        fun ViewGroup.tell(left: Int = 0, top: Int = 0, right: Int = 0) {
            all.inset(left, top, right, 0).toWindowInsets()?.let(::dispatchApplyWindowInsets)
        }
        if (mirrored) board.tell(left = new.left) else board.tell(right = new.right)
        card.tell(new.left, new.top, new.right)
        return insets
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val height = MeasureSpec.getSize(heightMeasureSpec)
        setMeasuredDimension(width, height)
        if (width != wide) {
            wide = width
            follow()
        }
        fun View.fill(width: Int, height: Int) =
            measure(
                MeasureSpec.makeMeasureSpec(maxOf(0, width), MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(maxOf(0, height), MeasureSpec.EXACTLY),
            )
        // The board gets no narrower than this. From there on the note moves over it.
        val least = divider.chosen.takeUnless { dragging || it == Snap.Note } ?: Snap.Third
        board.fill(maxOf(at, place(least)) - gap, height)
        val end = if (mirrored) edges.left else edges.right
        card.fill(width - end - edge - gap - at, height - edges.top)
        handle.fill(look.pixels(48f), look.pixels(48f))
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        fun View.put(start: Int, top: Int) {
            val x = if (mirrored) wide - start - measuredWidth else start
            layout(x, top, x + measuredWidth, top + measuredHeight)
        }
        board.put(0, 0)
        card.put(at + gap, edges.top)
        handle.put(at - handle.measuredWidth / 2, (measuredHeight - handle.measuredHeight) / 2)
    }

    /** Takes the divider to where it belongs by now. */
    fun turn() {
        if (divider.at != goal) go()
    }

    private fun go() {
        val from = at
        goal = divider.at
        val to = place(goal)
        halt()
        stage.reach()
        if (!isLaidOut) return rest()
        board.alpha = 1f
        moving = from
        motion =
            ValueAnimator.ofFloat(0f, 1f).apply {
                interpolator = FastOutSlowInInterpolator()
                addUpdateListener {
                    val done = it.animatedValue as Float
                    if (goal == Snap.Note) board.alpha = 1 - done
                    move(mix(from.toFloat(), to.toFloat(), done).roundToInt())
                }
                doOnEnd { if (motion === this) rest() }
                start()
            }
    }

    /** Stops the divider where it is, for something else to move it. */
    private fun halt() {
        val last = motion ?: return
        motion = null
        last.cancel()
    }

    private fun move(to: Int) {
        moving = to
        requestLayout()
        follow()
    }

    private fun rest() {
        motion = null
        moving = null
        showScrollBar(true)
        board.alpha = if (goal == Snap.Note) 0f else 1f
        requestLayout()
        follow()
    }

    /** The board's scroll bar would else come up for every step of a drag. */
    private fun showScrollBar(on: Boolean) {
        board.findViewById<View>(R.id.board_list)?.isVerticalScrollBarEnabled = on
    }

    /** Has all that depends on where the divider is, or on whether a note is open, follow that. */
    private fun follow() {
        val near = nearest
        empty.isVisible = !stage.holds && near != Snap.Board
        handle.contentDescription = describe(near)
        val measures = if (dragging) listOf(near) else listOf(divider.chosen, goal, near)
        val room = columnsAt(measures.find { it != Snap.Note } ?: Snap.Third)
        if (room == columns) return
        columns = room
        regroup()
    }

    /** As many as leave the cards at about the width that Keep's have. */
    private fun columnsAt(snap: Snap): Int {
        val sides = look.pixels(18f) + look.pixels(10f)
        val card = look.pixels(185f) + resources.getDimensionPixelSize(R.dimen.board_gap)
        val room = (snap.share * wide).roundToInt() - sides
        return maxOf(1, (room / card.toFloat()).roundToInt())
    }

    private fun describe(near: Snap): String {
        val name = look.getString(R.string.a11y_divider)
        val state =
            when (near) {
                Snap.Note -> if (mirrored) R.string.a11y_left_pane else R.string.a11y_right_pane
                Snap.Board -> if (mirrored) R.string.a11y_right_pane else R.string.a11y_left_pane
                else -> return name
            }
        return look.getString(state) + ", " + name
    }

    // Only a drag is taken from what lies under the handle. A tap there is for the card.

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                val bounds = Rect().also(handle::getHitRect)
                val meant = bounds.contains(event.x.roundToInt(), event.y.roundToInt())
                touched = event.x.takeIf { meant }
            }
            MotionEvent.ACTION_MOVE -> drag(event)
        }
        return dragging
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (touched == null) return false
        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> drag(event)
            MotionEvent.ACTION_UP,
            MotionEvent.ACTION_CANCEL -> if (dragging) release()
        }
        return true
    }

    private fun drag(event: MotionEvent) {
        val from = touched ?: return
        if (!dragging) {
            if (abs(event.x - from) < slop) return
            dragging = true
            handle.held = true
            showScrollBar(false)
            halt()
        }
        board.alpha = 1f
        val x = event.x.roundToInt().coerceIn(0, wide)
        move(if (mirrored) wide - x else x)
    }

    private fun release() {
        dragging = false
        handle.held = false
        divider.choose(nearest.takeUnless { it == Snap.Note && !stage.holds } ?: Snap.Third)
        go()
    }

    /**
     * Has screen readers offer to move the divider by a step. Keep's only goes from one edge to the
     * other for them.
     */
    private inner class Steps : AccessibilityDelegateCompat() {
        private val back
            get() =
                if (mirrored) AccessibilityActionCompat.ACTION_SCROLL_RIGHT
                else AccessibilityActionCompat.ACTION_SCROLL_LEFT

        private val on
            get() =
                if (mirrored) AccessibilityActionCompat.ACTION_SCROLL_LEFT
                else AccessibilityActionCompat.ACTION_SCROLL_RIGHT

        override fun onInitializeAccessibilityNodeInfo(
            host: View,
            info: AccessibilityNodeInfoCompat,
        ) {
            super.onInitializeAccessibilityNodeInfo(host, info)
            info.className = Button::class.java.name
            if (goal > if (stage.holds) Snap.Note else Snap.Third) {
                info.addAction(AccessibilityActionCompat.ACTION_SCROLL_BACKWARD)
                info.addAction(back)
            }
            if (goal < Snap.Board) {
                info.addAction(AccessibilityActionCompat.ACTION_SCROLL_FORWARD)
                info.addAction(on)
            }
        }

        override fun performAccessibilityAction(host: View, action: Int, args: Bundle?): Boolean {
            when (action) {
                AccessibilityActionCompat.ACTION_SCROLL_BACKWARD.id,
                back.id -> step(on = false)
                AccessibilityActionCompat.ACTION_SCROLL_FORWARD.id,
                on.id -> step(on = true)
                else -> return super.performAccessibilityAction(host, action, args)
            }
            return true
        }
    }

    /** Moves the divider one step towards the edge of the board, or [on] towards the note's. */
    fun step(on: Boolean) {
        divider.step(on, open = stage.holds)
        turn()
    }

    // As in Keep the way to move the divider is what a screen reader finds first.
    override fun addChildrenForAccessibility(children: ArrayList<View>) {
        super.addChildrenForAccessibility(children)
        if (children.remove(handle)) children.add(0, handle)
    }
}

/** What the open note fills: a card that is round at the top and goes on below the window. */
@SuppressLint("ViewConstructor")
private class Card(look: BoardContext) : FrameLayout(look) {
    init {
        setBackgroundColor(look.themeColor(colorSurfaceBright))
        val radius = look.pixels(16f)
        outlineProvider =
            object : ViewOutlineProvider() {
                // Up to Android 12 a view is only clipped to corners that are all alike.
                override fun getOutline(view: View, outline: Outline) =
                    outline.setRoundRect(0, 0, view.width, view.height + radius, radius.toFloat())
            }
        clipToOutline = true
    }
}

/** The line to drag the divider by. */
@SuppressLint("ViewConstructor")
private class Handle(private val look: BoardContext) : View(look) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    var held = false
        set(on) {
            field = on
            invalidate()
        }

    init {
        pointerIcon = PointerIcon.getSystemIcon(look, PointerIcon.TYPE_HORIZONTAL_DOUBLE_ARROW)
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    }

    override fun onDraw(canvas: Canvas) {
        val half = look.pixels(if (held) 12f else 4f) / 2f
        val long = look.pixels(if (held) 52f else 48f) / 2f
        paint.color =
            look.themeColor(
                when {
                    held -> colorOnSurface
                    isHovered -> colorSurfaceInverse
                    else -> colorOutline
                }
            )
        val x = width / 2f
        val y = height / 2f
        canvas.drawRoundRect(x - half, y - long, x + half, y + long, half, half, paint)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        // At the edge of the window a drag would be taken for the gesture that goes back.
        ViewCompat.setSystemGestureExclusionRects(this, listOf(Rect(0, 0, width, height)))
    }

    override fun onHoverEvent(event: MotionEvent): Boolean {
        val leaves = event.actionMasked == MotionEvent.ACTION_HOVER_EXIT
        isHovered = !leaves && abs(event.x - width / 2f) <= look.pixels(2f)
        // The card under it hears of the pointer as well, but not of a finger that explores.
        return super.onHoverEvent(event) || look.exploredByTouch()
    }

    override fun onHoverChanged(hovered: Boolean) = invalidate()
}

/**
 * The stage in its pane beside the board. The card of the note stays where it is: the note fades
 * in, over what is left of the last one if that was still open, and slides away.
 */
@SuppressLint("ViewConstructor")
internal class PaneStage(look: BoardContext, val divider: Divider) : NoteStage(look) {
    /** Runs when a note comes on stage and as soon as it begins to leave. */
    var changed: () -> Unit = {}

    override lateinit var over: ViewGroup

    override val closing
        get() = leaving != null

    override val covers
        get() = divider.at == Snap.Note

    override val full
        get() = covers

    /** Whether a note is open here. */
    val holds
        get() = shown != null && !closing

    /** How wide the note is that slides away. It stays so whatever becomes of the pane. */
    private var leaving: Int? = null

    /** Whether the next note fades in over the [last] one. */
    private var swaps = false
    private var last: View? = null

    override suspend fun open(id: String, new: Boolean) {
        val there = shown == id && isNotEmpty()
        val swaps = holds
        shown = id
        settle()
        this.swaps = swaps
        play(there, { getChildAt(childCount - 1).alpha = AccelerateDecelerate.transform(it) }) {
            NOTE_PANE_MS
        }
        settle()
    }

    override suspend fun close() {
        if (shown == null) return
        settle()
        leaving = width
        reach()
        changed()
        children.forEach { it.rows?.bare = true }
        val way = if (layoutDirection == LAYOUT_DIRECTION_RTL) width else -width
        play(there = true, { translationX = way * it * it }) { NOTE_PANE_MS }
        shown = null
        leaving = null
        reach()
        changed()
    }

    override fun leave(view: View) {
        if (swaps) {
            last = view
            view.rows?.bare = true
        } else {
            removeView(view)
            translationX = 0f
        }
        swaps = false
    }

    override fun settle() {
        last?.let(::removeView)
        last = null
        swaps = false
        leaving = null
        translationX = 0f
        for (view in children) {
            view.alpha = 1f
            view.rows?.bare = false
        }
        reach()
        changed()
    }

    /** What goes at once when a note does. Its color and its bars take their time. */
    private val View.rows: RowList?
        get() = findViewById(R.id.editor_rows)

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val kept = leaving?.let { MeasureSpec.makeMeasureSpec(it, MeasureSpec.EXACTLY) }
        super.onMeasure(kept ?: widthMeasureSpec, heightMeasureSpec)
    }
}

/** How long a note takes to appear in its pane, or to leave it. */
private const val NOTE_PANE_MS = 200
