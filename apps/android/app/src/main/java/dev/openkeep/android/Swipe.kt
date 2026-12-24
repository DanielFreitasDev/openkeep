package dev.openkeep.android

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.annotation.SuppressLint
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewPropertyAnimator
import kotlin.math.abs
import kotlin.math.max

/**
 * Swipes [card] sideways. Where it may go it follows the finger and leaves for good past 40 % of
 * its width or on a fling; elsewhere it only wobbles.
 */
internal abstract class Swipe(private val card: View, private val tracker: VelocityTracker) :
    View.OnTouchListener {
    private val slop = ViewConfiguration.get(card.context).scaledTouchSlop * 2
    private val fling = ViewConfiguration.get(card.context).scaledMinimumFlingVelocity * 25
    private var leaves = false
    private var swiping = false
    private var start = 0f
    private var origin = 0f

    /** Whether touches concern the card at the moment. */
    protected open fun listens() = true

    /** A finger went down on the card. Answers whether it can be swiped away. */
    protected abstract fun touched(): Boolean

    /** The finger swipes. */
    protected open fun began() = Unit

    /** The card was let go to leave, which [motion] is about to show. */
    protected open fun leaving(motion: ViewPropertyAnimator) = Unit

    /** The card is out of sight, and back in its place for whatever it shows next. */
    protected abstract fun left()

    // A swipe is no click: the card's own touch handling reports those.
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouch(view: View, event: MotionEvent): Boolean {
        if (!listens()) return false
        when (event.action) {
            MotionEvent.ACTION_DOWN -> {
                leaves = touched()
                tracker.clear()
                tracker.addMovement(event)
                swiping = false
                start = event.x
                return false
            }
            MotionEvent.ACTION_MOVE -> {
                tracker.addMovement(event)
                if (swiping) {
                    card.isActivated = false
                    card.isPressed = false
                    val x = (card.translationX + event.x - origin) * if (leaves) 1f else .1f
                    val fade = if (leaves) 2f / card.width else 0f
                    card.alpha = max(.2f, 1f - abs(x) * fade)
                    card.translationX = x
                } else {
                    if (abs(event.x - start) <= slop) return false
                    swiping = true
                    card.parent.requestDisallowInterceptTouchEvent(true)
                    // The card saw the finger go down and would take a short swipe for a click.
                    val cancel = MotionEvent.obtain(event)
                    cancel.action = MotionEvent.ACTION_CANCEL
                    card.onTouchEvent(cancel)
                    cancel.recycle()
                    began()
                    origin = event.x
                }
            }
            MotionEvent.ACTION_UP -> {
                card.isActivated = false
                if (!swiping) return false
                swiping = false
                tracker.addMovement(event)
                tracker.computeCurrentVelocity(1000)
                val away = abs(card.translationX) > card.width * .4f
                if (!away && abs(tracker.xVelocity) <= fling) {
                    comeBack()
                    return false
                }
                if (!leaves) {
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
        card.animate().translationX(0f).alpha(1f).apply(set).setListener(Rest()).start()
    }

    private fun leave() {
        val away = if (card.translationX > 0) card.width else -card.width
        val motion = card.animate().translationX(away.toFloat()).alpha(0f).setListener(Rest(::left))
        leaving(motion)
        motion.start()
    }

    /** Has the card be where it belongs once a motion of it is over. */
    private inner class Rest(private val then: () -> Unit = {}) : AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: Animator) {
            card.animate().setListener(null)
            card.translationX = 0f
            card.alpha = 1f
            then()
        }
    }

    /** Overshoots its rest once on the way back. */
    private fun wobble(at: Float): Float {
        val x = at * .7071f
        return if (x < .35355f) 8 * x * x else 8 * (x - .53033f) * (x - .53033f) + .8f
    }
}
