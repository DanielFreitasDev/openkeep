package dev.openkeep.android

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.annotation.SuppressLint
import android.graphics.Rect
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewPropertyAnimator
import androidx.recyclerview.widget.DefaultItemAnimator
import androidx.recyclerview.widget.ItemTouchHelper
import androidx.recyclerview.widget.RecyclerView
import kotlin.math.abs
import kotlin.math.max

/*
 * What a finger does to the cards, with the numbers of Keep's own classes. The library does the
 * rest: ItemTouchHelper drags and DefaultItemAnimator moves the cards out of the way.
 */

/** Half the gap on each side of a card and a whole one under it. */
internal class BoardSpacing(private val gap: Int) : RecyclerView.ItemDecoration() {
    override fun getItemOffsets(
        outRect: Rect,
        view: View,
        parent: RecyclerView,
        state: RecyclerView.State,
    ) = outRect.set(gap / 2, 0, gap / 2, gap)
}

internal class BoardAnimator : DefaultItemAnimator() {
    override fun onAddStarting(item: RecyclerView.ViewHolder) = settling(item, true)

    override fun onAddFinished(item: RecyclerView.ViewHolder) = settling(item, false)

    override fun onMoveStarting(item: RecyclerView.ViewHolder) = settling(item, true)

    override fun onMoveFinished(item: RecyclerView.ViewHolder) = settling(item, false)

    private fun settling(item: RecyclerView.ViewHolder, on: Boolean) {
        if (item is NoteHolder) item.settling = on
    }
}

/**
 * Swipes a card sideways. Where notes can be archived the card follows the finger and leaves for
 * good past 40 % of its width or on a fling; elsewhere it only wobbles.
 */
internal class CardSwipe(private val pane: BoardPane, private val holder: NoteHolder) :
    View.OnTouchListener {
    private val card = holder.card
    private val slop = ViewConfiguration.get(card.context).scaledTouchSlop * 2
    private val fling = ViewConfiguration.get(card.context).scaledMinimumFlingVelocity * 25
    private var archives = false
    private var swiping = false
    private var start = 0f
    private var origin = 0f

    // A swipe is no click: the card's own touch handling reports those.
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouch(view: View, event: MotionEvent): Boolean {
        if (pane.selecting || holder.settling) return false
        when (event.action) {
            MotionEvent.ACTION_DOWN -> {
                pane.clickable = true
                archives = pane.archives(holder.note)
                pane.tracker.clear()
                pane.tracker.addMovement(event)
                swiping = false
                start = event.x
                return false
            }
            MotionEvent.ACTION_MOVE -> {
                pane.tracker.addMovement(event)
                if (swiping) {
                    card.isActivated = false
                    card.isPressed = false
                    val x = (card.translationX + event.x - origin) * if (archives) 1f else .1f
                    val fade = if (archives) 2f / card.width else 0f
                    card.alpha = max(.2f, 1f - abs(x) * fade)
                    card.translationX = x
                } else {
                    if (abs(event.x - start) <= slop) return false
                    swiping = true
                    card.parent.requestDisallowInterceptTouchEvent(true)
                    pane.clickable = false
                    pane.pullable = false
                    origin = event.x
                }
            }
            MotionEvent.ACTION_UP -> {
                card.isActivated = false
                if (!swiping) return false
                swiping = false
                pane.tracker.addMovement(event)
                pane.tracker.computeCurrentVelocity(1000)
                val away = abs(card.translationX) > card.width * .4f
                if (!away && abs(pane.tracker.xVelocity) <= fling) {
                    comeBack()
                    return false
                }
                if (!archives) {
                    comeBack { setInterpolator(::wobble).setDuration(600) }
                    return false
                }
                leave()
            }
            MotionEvent.ACTION_CANCEL -> {
                card.isActivated = false
                comeBack()
                return false
            }
            else -> return false
        }
        return true
    }

    private fun comeBack(set: ViewPropertyAnimator.() -> Unit = {}) {
        card.animate().translationX(0f).alpha(1f).setListener(null).apply(set).start()
    }

    private fun leave() {
        pane.leaving?.cancel()
        val note = holder.note
        pane.leaving =
            card
                .animate()
                .translationX(
                    if (card.translationX > 0) card.width.toFloat() else -card.width.toFloat()
                )
                .alpha(0f)
                .setListener(
                    object : AnimatorListenerAdapter() {
                        override fun onAnimationEnd(animation: Animator) {
                            card.animate().setListener(null)
                            card.translationX = 0f
                            card.alpha = 1f
                            pane.leaving = null
                            pane.swept(note)
                        }
                    }
                )
        pane.leaving?.start()
    }

    /** Overshoots its rest once on the way back. */
    private fun wobble(at: Float): Float {
        val x = at * .7071f
        return if (x < .35355f) 8 * x * x else 8 * (x - .53033f) * (x - .53033f) + .8f
    }
}

/** Drags a held card to another place among the cards of its own section. */
internal class CardDrag(private val pane: BoardPane) : ItemTouchHelper.Callback() {
    private var held: NoteHolder? = null

    override fun isLongPressDragEnabled() = false

    override fun isItemViewSwipeEnabled() = false

    override fun onSwiped(holder: RecyclerView.ViewHolder, direction: Int) = Unit

    override fun getMovementFlags(list: RecyclerView, holder: RecyclerView.ViewHolder) =
        makeMovementFlags(
            ItemTouchHelper.UP or
                ItemTouchHelper.DOWN or
                ItemTouchHelper.START or
                ItemTouchHelper.END,
            0,
        )

    override fun onSelectedChanged(holder: RecyclerView.ViewHolder?, state: Int) {
        super.onSelectedChanged(holder, state)
        if (holder is NoteHolder && state == ItemTouchHelper.ACTION_STATE_DRAG) {
            held = holder
            pane.lift(holder)
        } else if (state == ItemTouchHelper.ACTION_STATE_IDLE) {
            held?.card?.cardElevation = 0f
            held = null
        }
    }

    override fun onMove(
        list: RecyclerView,
        holder: RecyclerView.ViewHolder,
        target: RecyclerView.ViewHolder,
    ) = holder is NoteHolder && target is NoteHolder && pane.move(holder, target)

    override fun clearView(list: RecyclerView, holder: RecyclerView.ViewHolder) {
        super.clearView(list, holder)
        if (holder is NoteHolder) pane.drop(holder)
    }
}

/** The ids of the notes that share a section with the one at [index]. */
internal fun List<BoardRow>.sectionAt(index: Int): List<String> {
    val heading = (index downTo 0).firstOrNull { this[it] !is BoardRow.Note } ?: -1
    return drop(heading + 1).takeWhile { it is BoardRow.Note }.map { it.key }
}
