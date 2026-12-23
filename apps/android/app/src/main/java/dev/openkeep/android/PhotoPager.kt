package dev.openkeep.android

import android.content.Context
import android.util.AttributeSet
import android.view.MotionEvent
import androidx.viewpager.widget.ViewPager

/**
 * Turns pictures over, unless the one at hand can itself still move the way the finger goes. The
 * next one comes up from behind while this one slides away.
 */
internal class PhotoPager(context: Context, attrs: AttributeSet? = null) :
    ViewPager(context, attrs) {
    /** Finds the picture at hand. */
    var photo: () -> PhotoView? = { null }

    /** The finger to follow, and where it was last. */
    private var finger = MotionEvent.INVALID_POINTER_ID
    private var last = 0f

    init {
        setPageTransformer(true) { page, position ->
            // Beyond this the page has to be out of the way of the fingers again.
            val behind = if (position >= 0 && position < 1) position else 0f
            page.translationX = -behind * page.width
            page.alpha = 1 - behind
            page.scaleX = 1 - behind * .3f
            page.scaleY = page.scaleX
        }
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> follow(event, 0)
            MotionEvent.ACTION_POINTER_UP ->
                if (event.getPointerId(event.actionIndex) == finger)
                    follow(event, if (event.actionIndex == 0) 1 else 0)
            MotionEvent.ACTION_UP,
            MotionEvent.ACTION_CANCEL -> finger = MotionEvent.INVALID_POINTER_ID
            MotionEvent.ACTION_MOVE -> {
                val x = event.findPointerIndex(finger).let { if (it < 0) last else event.getX(it) }
                val photo = photo()
                val left = photo?.goesOn(left = true) == true
                val right = photo?.goesOn(left = false) == true
                if (left && right || left && x > last || right && x < last) {
                    last = x
                    return false
                }
            }
        }
        return super.onInterceptTouchEvent(event)
    }

    private fun follow(event: MotionEvent, index: Int) {
        finger = event.getPointerId(index)
        last = event.getX(index)
    }
}
