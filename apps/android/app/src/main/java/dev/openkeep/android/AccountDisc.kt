package dev.openkeep.android

import android.animation.Animator
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.annotation.SuppressLint
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import androidx.core.animation.doOnEnd
import androidx.core.view.doOnPreDraw
import androidx.core.view.isVisible
import kotlin.math.abs

/**
 * The [disc] with the letter of the account in use. A swipe down over it goes on with the next
 * account and a swipe up with the one before, as in Google's apps.
 */
@SuppressLint("ClickableViewAccessibility")
internal class AccountDisc(
    private val disc: ViewGroup,
    private val letter: View,
    /**
     * How many accounts there are to go round. Not before that is known does a swipe do a thing.
     */
    private val count: () -> Int,
    private val turn: (forward: Boolean, refused: () -> Unit) -> Unit,
) {
    /** Whether the finger that is down has had its swipe. */
    private var swiped = false
    private val gestures =
        GestureDetector(
            disc.context,
            object : GestureDetector.SimpleOnGestureListener() {
                override fun onDown(event: MotionEvent): Boolean {
                    swiped = false
                    return false
                }

                override fun onScroll(
                    from: MotionEvent?,
                    to: MotionEvent,
                    left: Float,
                    up: Float,
                ): Boolean {
                    if (swiped || abs(up) <= abs(left) || count() == 0) return false
                    swiped = true
                    disc.isEnabled = false
                    disc.isPressed = false
                    swipe(down = up < 0)
                    return true
                }
            },
        )

    init {
        disc.setOnTouchListener { _, event ->
            if (event.actionMasked == MotionEvent.ACTION_DOWN)
                disc.requestDisallowInterceptTouchEvent(true)
            gestures.onTouchEvent(event)
        }
    }

    private fun swipe(down: Boolean) {
        val way = disc.height * if (down) .4f else -.4f
        val slide = ObjectAnimator.ofFloat(letter, View.TRANSLATION_Y, way).setDuration(100)
        if (count() == 1) {
            // There is nowhere to go: it bounces.
            slide.repeatMode = ObjectAnimator.REVERSE
            slide.repeatCount = 1
            slide.play { disc.isEnabled = true }
            return
        }
        val fade = ObjectAnimator.ofFloat(letter, View.ALPHA, 1f, 0f).setDuration(50)
        fade.startDelay = 50
        together(slide, fade).play { turn(down, ::arrive) }
    }

    /** Has the letter that a swipe has brought grow out of the middle of the disc. */
    fun arrive() {
        disc.isEnabled = false
        letter.isVisible = false
        disc.doOnPreDraw {
            disc.post {
                letter.isVisible = true
                letter.translationY = 0f
                val across = ObjectAnimator.ofFloat(letter, View.SCALE_X, .067f, 1f)
                val along = ObjectAnimator.ofFloat(letter, View.SCALE_Y, .067f, 1f)
                val fade = ObjectAnimator.ofFloat(letter, View.ALPHA, .125f, 1f).setDuration(117)
                together(across.setDuration(233), along.setDuration(233), fade).play {
                    disc.isEnabled = true
                }
            }
        }
        disc.invalidate()
    }

    private fun together(vararg animators: Animator) =
        AnimatorSet().apply { playTogether(*animators) }

    private fun Animator.play(end: () -> Unit) {
        doOnEnd { end() }
        start()
    }
}
