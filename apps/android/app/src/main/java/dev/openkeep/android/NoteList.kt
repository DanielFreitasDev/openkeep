package dev.openkeep.android

import android.content.Context
import android.os.SystemClock
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.MotionEvent.ACTION_CANCEL
import android.view.MotionEvent.ACTION_UP
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The rows of an open note, one of which can be dragged up and down by its grip. While that goes
 * on, a copy of the row follows the finger over the list, and in the list a gap takes the place
 * where the row would be. The rules are those of the reference's list.
 */
internal class NoteList(context: Context, attrs: AttributeSet?) : FrameLayout(context, attrs) {
    /** Moves items about. Places are rows of the list as it is, with the gap among them. */
    interface Mover {
        /** Has a gap stand for [row] in the list, and answers a copy of it. Null if it stays. */
        fun lift(row: RowList.Row): View?

        val places: IntRange
        var gap: Int

        /** Puts what was lifted where the gap is. */
        fun drop()
    }

    var mover: Mover? = null

    val rows: RowList = inflate(context, R.layout.editor_rows, this).findViewById(R.id.editor_rows)

    /** The copy, in a holder of its own that casts the shadow. */
    private val ghost =
        FrameLayout(context).also {
            it.outlineProvider = ViewOutlineProvider.BOUNDS
            it.visibility = GONE
            addView(it, MATCH_PARENT, LayoutParams.WRAP_CONTENT)
        }

    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val edge = context.pixels(56f)
    private val fastest = context.pixels(2000f) / 1000f

    /** The row whose grip the finger is on, and where it was when it was lifted. */
    private var grabbed: RowList.Row? = null
    private var top = 0

    /** How fast the list scrolls because of the drag, in pixels a millisecond, and since when. */
    private var speed = 0f
    private var scrolled = 0L

    /** The finger is on the grip in [view]. */
    fun grab(view: View) {
        grabbed = rows.rowOf(view)
    }

    private val drags =
        GestureDetector(
                context,
                object : GestureDetector.SimpleOnGestureListener() {
                    override fun onScroll(
                        down: MotionEvent?,
                        now: MotionEvent,
                        dx: Float,
                        dy: Float,
                    ): Boolean {
                        val row = grabbed ?: return false
                        if (down == null) return false
                        val far = now.y - down.y
                        if (ghost.childCount == 0) {
                            if (abs(far) < slop || abs(far) < abs(now.x - down.x)) return false
                            if (!lift(row)) {
                                grabbed = null
                                return false
                            }
                        }
                        ghost.y = top + far
                        scrollNear(now.y)
                        settle()
                        return true
                    }
                },
            )
            .apply {
                setIsLongpressEnabled(false)
                setOnDoubleTapListener(null)
            }

    private fun lift(row: RowList.Row): Boolean {
        val index = rows.indexOf(row.key)
        if (index < 0) return false
        top = rows.topOf(index)
        val copy = mover?.lift(row) ?: return false
        ghost.visibility = VISIBLE
        ghost.elevation = context.pixels(2f) + rows.elevation
        ghost.addView(copy)
        return true
    }

    /** Scrolls the list while the finger is near one of its ends, faster the nearer it is. */
    private fun scrollNear(y: Float) {
        val into =
            if (y < edge) -(edge - y) / edge
            else if (y > height - edge) (y - height + edge) / edge else 0f
        if (into != 0f && speed == 0f) {
            scrolled = SystemClock.uptimeMillis()
            postOnAnimation(scroll)
        }
        speed = into * abs(into) * fastest
    }

    private val scroll =
        object : Runnable {
            override fun run() {
                if (speed == 0f) return
                val now = SystemClock.uptimeMillis()
                if (now > scrolled) {
                    rows.scrollBy(0, (speed * (now - scrolled)).roundToInt())
                    scrolled = now
                    settle()
                }
                postOnAnimation(this)
            }
        }

    /** Moves the gap to the place nearest to the copy. */
    private fun settle() {
        val mover = mover ?: return
        rows.arrange()
        val from = mover.gap
        var y = ghost.y
        val down = y > rows.topOf(from)
        // Going down, it is the lower edges that have to meet.
        fun edgeOf(index: Int) = rows.topOf(index) + if (down) rows.heightOf(index) else 0
        if (down) y += rows.heightOf(from)
        var gap = from
        while (true) {
            val next = if (down) gap + 1 else gap - 1
            if (next !in mover.places) break
            if (abs(edgeOf(gap) - y) < abs(edgeOf(next) - y)) break
            gap = next
            if (if (down) y < edgeOf(gap) else y > edgeOf(gap)) break
        }
        if (gap != from) mover.gap = gap
    }

    private fun drop() {
        grabbed = null
        speed = 0f
        if (ghost.childCount == 0) return
        ghost.removeAllViews()
        ghost.visibility = GONE
        mover?.drop()
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        if (super.onInterceptTouchEvent(event)) return true
        return drags.onTouchEvent(event).also { release(event) }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        drags.onTouchEvent(event)
        release(event)
        return true
    }

    private fun release(event: MotionEvent) {
        if (event.actionMasked == ACTION_UP || event.actionMasked == ACTION_CANCEL) drop()
    }

    private companion object {
        const val MATCH_PARENT = LayoutParams.MATCH_PARENT
    }
}
