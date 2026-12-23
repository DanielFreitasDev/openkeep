package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.os.SystemClock
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.ViewConfiguration
import androidx.core.graphics.withMatrix
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign

/** How long a double tap takes to enlarge a picture or to show it whole again. */
private const val ZOOM_MS = 200

/** How long a picture may stay larger than it can be, and out of its place. */
private const val STRETCHED_MS = 600L
private const val ASTRAY_MS = 250L

/** How far out of its place a picture is put back at once, in pixels. */
private const val NEARLY = 20f

/** What a thrown picture loses of its speed, in pixels per second, every second. */
private const val FRICTION = 20_000f

/**
 * A picture that shows whole and that fingers can enlarge and move about. The distances and times
 * are those of the reference's viewer, which goes by the clock: the system's setting for the speed
 * of animations does not change them.
 */
internal class PhotoView(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {
    private val fitted = Matrix()
    private val place = Matrix()
    private val values = FloatArray(9)
    private val source = RectF()
    private val spot = RectF()

    /** How small and how large the picture can be. */
    private var smallest = 1f
    private var largest = 4f

    /** What moves the picture by itself: a double tap, or the finger that threw it. */
    private var zooming: Runnable? = null
    private var flying: Runnable? = null
    private val shrink = Runnable { shrink() }
    private val settle = Runnable { move(0f, 0f) }

    /** Hears of a tap that is not the first of two, and of a finger that stays. */
    var tapped: () -> Unit = {}
    var held: () -> Unit = {}

    var picture: Drawable? = null
        set(value) {
            field = value
            fit()
        }

    private val scale: Float
        get() {
            place.getValues(values)
            return values[Matrix.MSCALE_X]
        }

    /** The part of the view that the picture takes, or would take beyond its edges. */
    private fun spot() = spot.also { place.mapRect(it, source) }

    /** Shows the whole picture, in the middle and no larger than it is. */
    private fun fit() {
        val picture = picture ?: return
        if (width == 0 || height == 0) return
        val (wide, high) = picture.intrinsicWidth to picture.intrinsicHeight
        picture.setBounds(0, 0, wide, high)
        source.set(0f, 0f, wide.toFloat(), high.toFloat())
        val room = RectF(0f, 0f, width.toFloat(), height.toFloat())
        val own = RectF(source)
        own.offset(width / 2 - wide / 2f, height / 2 - high / 2f)
        val target = if (room.contains(own)) own else room
        fitted.setRectToRect(source, target, Matrix.ScaleToFit.CENTER)
        place.set(fitted)
        smallest = if (wide >= width || high >= height) scale else 1f
        largest = max(smallest * 4, 4f)
        invalidate()
    }

    /** Shows the whole picture again, as it did at first. */
    fun reset() {
        place.set(fitted)
        invalidate()
    }

    /** Whether more of the picture would show on its left, or on its right, if it moved. */
    fun goesOn(left: Boolean): Boolean {
        if (flying != null) return true
        val spot = spot()
        return spot.width() > width && if (left) spot.left < 0 else spot.right > width
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        if (changed) fit()
    }

    override fun onDraw(canvas: Canvas) {
        canvas.withMatrix(place) { picture?.draw(this) }
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        for (motion in listOfNotNull(zooming, flying, shrink, settle)) removeCallbacks(motion)
        zooming = null
        flying = null
    }

    /** Moves the picture as far as it goes, and answers whether that was all the way. */
    private fun move(x: Float, y: Float): Pair<Boolean, Boolean> {
        val spot = spot()
        val dx = shift(spot.left, spot.right, width, x)
        val dy = shift(spot.top, spot.bottom, height, y)
        place.postTranslate(dx, dy)
        invalidate()
        return (dx == x) to (dy == y)
    }

    /** How far a side can really move by [wish] pixels. What has room to spare stays centered. */
    private fun shift(start: Float, end: Float, room: Int, wish: Float) =
        if (end - start < room) (room - end - start) / 2 else max(room - end, min(-start, wish))

    /** Puts a picture that left its place back into it, after a while if it is far out. */
    private fun comeBack() {
        val spot = spot()
        val x = shift(spot.left, spot.right, width, 0f)
        val y = shift(spot.top, spot.bottom, height, 0f)
        if (abs(x) <= NEARLY && abs(y) <= NEARLY) settle.run() else postDelayed(settle, ASTRAY_MS)
    }

    private fun scaleTo(next: Float, x: Float, y: Float) {
        val now = scale
        val scale = next.coerceIn(smallest, largest * 1.5f)
        if (scale > largest && now <= largest) postDelayed(shrink, STRETCHED_MS)
        place.postScale(scale / now, scale / now, x, y)
        invalidate()
    }

    /** Brings a picture that was enlarged too much down to its largest size. */
    private fun shrink() {
        val now = scale
        if (now <= largest) return
        val spot = spot()
        // Around these points the edges of the picture end up on those of the view.
        val ratio = largest / now
        fun around(start: Float, end: Float, room: Int): Float {
            val first = -start * ratio / (1 - ratio)
            val last = (room - end * ratio) / (1 - ratio)
            return if (last > first) (last + first) / 2 else min(max(last, room / 2f), first)
        }
        zoom(largest, around(spot.left, spot.right, width), around(spot.top, spot.bottom, height))
    }

    /** Enlarges the picture around a finger, or shows the whole of it. */
    private fun zoom(finger: MotionEvent) {
        val now = scale
        val spot = spot()
        if (now > smallest) {
            val ratio = smallest / now
            zoom(
                smallest,
                (width / 2 - spot.centerX() * ratio) / (1 - ratio),
                (height / 2 - spot.centerY() * ratio) / (1 - ratio),
            )
            return
        }
        val next = min(largest, max(smallest, now * 2))
        fun around(start: Float, end: Float, room: Int, at: Float): Float {
            val spare = (room - (end - start)) * now / next
            return if (end - start <= spare * 2) (start + end) / 2
            else min(max(start + spare, at), end - spare)
        }
        zoom(
            next,
            around(spot.left, spot.right, width, finger.x),
            around(spot.top, spot.bottom, height, finger.y),
        )
    }

    private fun zoom(to: Float, x: Float, y: Float) {
        if (zooming != null) return
        val from = scale
        val start = SystemClock.uptimeMillis()
        zooming =
            object : Runnable {
                    override fun run() {
                        val part = min(1f, (SystemClock.uptimeMillis() - start) / ZOOM_MS.toFloat())
                        scaleTo(if (part == 1f) to else from + (to - from) * part, x, y)
                        if (part < 1) postOnAnimation(this) else zooming = null
                    }
                }
                .also(::postOnAnimation)
    }

    /** Lets the picture fly on at the speed of the finger, slower and slower. */
    private fun fly(speedX: Float, speedY: Float) {
        val speed = hypot(speedX, speedY)
        if (speed == 0f || flying != null) return
        flying =
            object : Runnable {
                    var x = speedX
                    var y = speedY
                    var slowdownX = FRICTION * speedX / speed
                    var slowdownY = FRICTION * speedY / speed
                    var last = SystemClock.uptimeMillis()

                    override fun run() {
                        val now = SystemClock.uptimeMillis()
                        val time = (now - last) / 1000f
                        last = now
                        val (nextX, nextY) = slow(x, slowdownX * time) to slow(y, slowdownY * time)
                        val (freeX, freeY) = move((x + nextX) / 2 * time, (y + nextY) / 2 * time)
                        x = nextX
                        y = nextY
                        // Along an edge it goes on with the speed it has in that direction alone.
                        if (!freeY) {
                            slowdownX = FRICTION * sign(x)
                            y = 0f
                        }
                        if (!freeX) {
                            slowdownY = FRICTION * sign(y)
                            x = 0f
                        }
                        if (x != 0f || y != 0f) postOnAnimation(this)
                        else {
                            flying = null
                            comeBack()
                        }
                    }

                    fun slow(speed: Float, by: Float) = if (abs(speed) > abs(by)) speed - by else 0f
                }
                .also(::postOnAnimation)
    }

    private fun hold() {
        flying?.let(::removeCallbacks)
        flying = null
        removeCallbacks(settle)
    }

    private val taps =
        GestureDetector(
            context,
            object : GestureDetector.SimpleOnGestureListener() {
                private val slop = ViewConfiguration.get(context).scaledTouchSlop
                private var startX = 0f
                private var startY = 0f
                private var twice = false

                override fun onDown(event: MotionEvent): Boolean {
                    hold()
                    return true
                }

                override fun onScroll(
                    first: MotionEvent?,
                    event: MotionEvent,
                    x: Float,
                    y: Float,
                ): Boolean {
                    if (zooming == null) move(-x, -y)
                    return true
                }

                override fun onFling(
                    first: MotionEvent?,
                    event: MotionEvent,
                    x: Float,
                    y: Float,
                ): Boolean {
                    if (zooming == null) fly(x, y)
                    return true
                }

                override fun onSingleTapConfirmed(event: MotionEvent): Boolean {
                    tapped()
                    return true
                }

                // The finger of a second tap may stay for long while it scales the picture.
                override fun onLongPress(event: MotionEvent) {
                    if (!pinches.isInProgress) held()
                }

                // The second tap counts once its finger is up: until then it may go on to scale.
                override fun onDoubleTapEvent(event: MotionEvent): Boolean {
                    when (event.actionMasked) {
                        MotionEvent.ACTION_DOWN -> {
                            startX = event.x
                            startY = event.y
                            twice = true
                        }
                        MotionEvent.ACTION_MOVE ->
                            if (hypot(event.x - startX, event.y - startY) > slop) twice = false
                        MotionEvent.ACTION_UP -> if (twice) zoom(event)
                    }
                    return true
                }
            },
        )

    private val pinches =
        ScaleGestureDetector(
            context,
            object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
                override fun onScale(detector: ScaleGestureDetector): Boolean {
                    if (zooming == null)
                        scaleTo(scale * detector.scaleFactor, detector.focusX, detector.focusY)
                    return true
                }
            },
        )

    // A tap hides what is around the picture: nothing for assistive technology to offer.
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        pinches.onTouchEvent(event)
        taps.onTouchEvent(event)
        val last = event.actionMasked
        if (last == MotionEvent.ACTION_UP || last == MotionEvent.ACTION_CANCEL)
            if (flying == null) comeBack()
        return true
    }
}
