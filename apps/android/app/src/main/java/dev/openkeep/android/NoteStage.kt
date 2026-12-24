package dev.openkeep.android

import android.animation.Animator
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.os.Build
import android.view.Gravity
import android.view.MotionEvent
import android.view.RoundedCorner
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.animation.LinearInterpolator
import android.widget.FrameLayout
import androidx.activity.BackEventCompat
import androidx.compose.animation.core.Easing
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.toRect
import androidx.compose.ui.viewinterop.AndroidView
import androidx.coordinatorlayout.widget.CoordinatorLayout
import androidx.core.animation.doOnEnd
import androidx.core.graphics.withClip
import androidx.core.graphics.withSave
import androidx.core.graphics.withTranslation
import androidx.core.view.OneShotPreDrawListener
import androidx.core.view.children
import androidx.core.view.doOnPreDraw
import androidx.core.view.isNotEmpty
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * Opens and closes notes the way Keep does. It lies over the board and under the board's drawer,
 * and holds the open note. A note with a card on the board grows out of that card and shrinks back
 * into it (Material's container transform); one without a card, such as a new note, fades through.
 * The predictive back gesture shrinks the note under the finger first.
 */
@SuppressLint("ViewConstructor")
internal class NoteStage(look: BoardContext) : FrameLayout(look) {
    private class Run(
        val entering: Boolean,
        val card: BoardCard?,
        val start: Rect,
        val end: Rect,
        val startRadius: Float,
        val endRadius: Float,
        /** The container left the predictive back preview, which drops the note's content. */
        val emptied: Boolean,
    )

    private class Preview(val event: BackEventCompat, val startY: Float)

    /** Finds the card of a note on the board, when it is on screen. */
    var card: (String) -> BoardCard? = { null }

    /**
     * What lies under the stage. It fades out as a new note opens and back in after it, and is
     * neither drawn nor reached while a note covers it.
     */
    var board: ViewGroup? = null

    /** All of the screen, with the drawer. */
    var screen: View? = null

    /** Whether another screen lies over the stage and the board. */
    var covered = false
        set(on) {
            field = on
            reach()
        }

    /** The color of the note: all that remains of it once a predictive back gesture commits. */
    var fill = Color.TRANSPARENT

    /** The note on stage: opening, open or closing. */
    var shown by mutableStateOf<String?>(null)
        private set

    /** The card the note stands in for; the board leaves its place empty. */
    var hidden by mutableStateOf<String?>(null)
        private set

    /** True while the note covers the board completely. */
    var covering by mutableStateOf(false)
        private set

    private var run: Run? = null
    private var preview: Preview? = null

    /** The progress of [run], eased, and how much of [preview] is left. */
    private var progress = 0f
    private var held = 1f

    /** Whether a note is on its way back to the board. Until it is there no other one opens. */
    val closing
        get() = run?.entering == false

    private val density = resources.displayMetrics.density
    private val edgeGap = 8 * density
    private val maxShift = 24 * density
    private val previewRadius = 28 * density
    private val cardRadius = 12 * density
    private var restingRadius = 0f

    private val size
        get() = Size(width.toFloat(), height.toFloat())

    private val clip = Path()
    private val paint = Paint()

    /** What waits for the view of the note that is [shown]. */
    private var arrival: (() -> Unit)? = null
    private var releasing: Animator? = null

    /** Puts the view of the note that is [shown] on stage. */
    fun enter(view: View) {
        addView(view)
        // Whoever goes by keys alone would be left on a card under the note.
        if (!isInTouchMode) view.requestFocus()
        arrival?.invoke()
        arrival = null
    }

    /**
     * Puts [id] on stage at once, as Keep does for notes opened from outside the app, and returns
     * when its view is there.
     */
    suspend fun present(id: String) {
        val there = shown == id && isNotEmpty()
        shown = id
        hidden = null
        covering = true
        settle()
        if (there) return
        suspendCancellableCoroutine { wait ->
            arrival = { wait.resume(Unit) }
            wait.invokeOnCancellation { arrival = null }
        }
    }

    /** Takes the note off the stage at once. */
    fun clear() {
        shown = null
        hidden = null
        covering = false
        settle()
    }

    /** Opens [id] out of its card, or fades it through when it has none or is a [new] note. */
    suspend fun open(id: String, new: Boolean = false) {
        val card = if (new) null else card(id)
        val from = card?.bounds()
        val there = shown == id && isNotEmpty()
        shown = id
        covering = false
        preview = null
        hidden = if (from != null) id else null
        begin(
            if (card != null && from != null)
                Run(true, card, from, size.toRect(), cardRadius, 0f, emptied = false)
            else Run(true, null, Rect.Zero, Rect.Zero, 0f, 0f, emptied = false)
        )
        play(there) { if (from != null) NOTE_OPEN_MS else NOTE_FADE_MS }
        covering = true
        settle()
    }

    suspend fun close() {
        val id = shown ?: return
        covering = false
        // By then the board has laid the note out where it belongs now.
        play(there = true) {
            val left = preview?.let(::current)
            val card = card(id)
            val to = card?.bounds()
            val from = left?.bounds(size) ?: size.toRect()
            preview = null
            hidden = if (to != null) id else null
            begin(
                if (card != null && to != null)
                // Keep rounds the leaving note to the preview's corners even without the gesture.
                Run(false, card, from, to, previewRadius, cardRadius, left != null)
                else Run(false, null, from, Rect.Zero, 0f, 0f, left != null)
            )
            if (to != null) NOTE_CLOSE_MS else NOTE_FADE_MS
        }
        hidden = null
        shown = null
        settle()
    }

    private fun begin(next: Run) {
        run = next
        advance(0f)
        reach()
    }

    /** Has keys and screen readers find what is on top. A note that leaves no longer is. */
    private fun reach() {
        reachable = !covered && !closing
        // For the moment nothing else can have the focus, so the screen as a whole gets it.
        if (closing && (hasFocus() || !isInTouchMode)) screen?.requestFocus()
        board?.reachable = !covered && (shown == null || closing)
    }

    /** Leaves the stage as it is, without any motion. */
    private fun settle() {
        run = null
        preview = null
        reach()
        board?.look(if (covering) 0f else 1f)
        invalidate()
    }

    private fun advance(to: Float) {
        progress = to
        invalidate()
        val now = run ?: return
        val fade = FadeThrough(to)
        when {
            now.card != null -> board?.look(1f)
            now.entering -> board?.look(fade.outgoing)
            else -> board?.look(fade.incoming, fade.scale)
        }
    }

    private fun View.look(alpha: Float, scale: Float = 1f) {
        this.alpha = alpha
        scaleX = scale
        scaleY = scale
    }

    /**
     * Runs the clock for as long as [ready] says, which is called just before the first frame that
     * has everything in its place. Until then the note may still have to get [there].
     */
    private suspend fun play(there: Boolean, ready: () -> Int) =
        suspendCancellableCoroutine<Unit> { wait ->
            var clock: Animator? = null
            var frame: OneShotPreDrawListener? = null
            val start = {
                frame = doOnPreDraw {
                    clock =
                        clock(ready(), Emphasized, ::advance).apply {
                            doOnEnd { if (wait.isActive) wait.resume(Unit) }
                            start()
                        }
                }
                invalidate()
            }
            if (there) start() else arrival = start
            wait.invokeOnCancellation {
                arrival = null
                frame?.removeListener()
                clock?.cancel()
            }
        }

    private fun clock(millis: Int, ease: Easing, step: (Float) -> Unit): Animator =
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = millis.toLong()
            interpolator = LinearInterpolator()
            addUpdateListener { step(ease.transform(it.animatedValue as Float)) }
        }

    /**
     * Holds the note where the predictive back gesture that began with [first] has it. As in Keep
     * one without a board under it does not move, for there is nothing to show behind it.
     */
    fun hold(event: BackEventCompat, first: BackEventCompat) {
        if (run != null || board == null) return
        if (event === first) restingRadius = displayCorner()
        releasing?.cancel()
        held = 1f
        preview = Preview(event, first.touchY)
        board?.look(1f)
        invalidate()
    }

    /** Lets go of the note: Keep springs it back in 100 ms. */
    fun release() {
        if (preview == null) return
        releasing =
            clock(100, AccelerateDecelerate) {
                    held = 1f - it
                    invalidate()
                }
                .apply {
                    doOnEnd {
                        releasing = null
                        if (held == 0f && run == null) settle()
                    }
                    start()
                }
    }

    private fun current(preview: Preview): BackPreview {
        val event = preview.event
        return backPreview(
            event.progress,
            event.swipeEdge == BackEventCompat.EDGE_LEFT,
            event.touchY - preview.startY,
            size,
            edgeGap,
            maxShift,
            restingRadius,
            previewRadius,
        )
    }

    // Only the drawing shrinks and moves: as in Keep, touches meet a full-size note while it opens.
    // While it closes they go to the board.
    override fun dispatchTouchEvent(event: MotionEvent) =
        !closing && super.dispatchTouchEvent(event)

    override fun dispatchDraw(canvas: Canvas) {
        val run = run
        val preview = preview
        when {
            run?.card != null -> canvas.transform(run, run.card)
            // No card to return to: what the gesture left behind fades away.
            run != null && run.emptied ->
                canvas.fill(run.start, fill, FadeThrough(progress).outgoing)
            run != null -> {
                val fade = FadeThrough(progress)
                canvas.withSave {
                    if (run.entering) scale(fade.scale, fade.scale, width / 2f, height / 2f)
                    note(if (run.entering) fade.incoming else fade.outgoing)
                }
            }
            preview != null -> canvas.hold(current(preview))
            else -> super.dispatchDraw(canvas)
        }
    }

    private fun Canvas.transform(run: Run, card: BoardCard) {
        val frame =
            containerTransform(
                progress,
                run.start,
                run.end,
                run.startRadius,
                run.endRadius,
                run.entering,
            )
        val at = frame.container
        fill(size.toRect(), Color.BLACK, frame.scrim)
        withClip(round(at, frame.radius)) {
            withTranslation(at.left, at.top) {
                val scale = if (run.entering) frame.startScale else frame.endScale
                scale(scale, scale)
                card.paint(this)
            }
            if (run.emptied) fill(at, fill, frame.startAlpha)
            else at(at) { note(if (run.entering) frame.endAlpha else frame.startAlpha) }
        }
    }

    private fun Canvas.hold(goal: BackPreview) {
        if (held == 1f) fill(size.toRect(), Color.BLACK, NOTE_SCRIM)
        val at = BackPreview(mix(1f, goal.scale, held), goal.offset * held, 0f).bounds(size)
        val radius = mix(restingRadius, goal.radius, held) * at.width / size.width
        withClip(round(at, radius)) { at(at) { note(1f) } }
    }

    /** Draws as if [place] were the whole stage. */
    private inline fun Canvas.at(place: Rect, draw: Canvas.() -> Unit) =
        withTranslation(place.left, place.top) {
            val scale = place.width / size.width
            scale(scale, scale)
            draw()
        }

    private fun Canvas.note(alpha: Float) {
        if (alpha <= 0f) return
        val saved =
            if (alpha == 1f) save()
            else saveLayerAlpha(0f, 0f, size.width, size.height, (alpha * 255).toInt())
        super.dispatchDraw(this)
        restoreToCount(saved)
    }

    private fun Canvas.fill(place: Rect, color: Int, alpha: Float) {
        paint.color = color
        paint.alpha = (alpha * 255).toInt()
        drawRect(place.left, place.top, place.right, place.bottom, paint)
    }

    private fun round(place: Rect, radius: Float): Path {
        clip.rewind()
        clip.addRoundRect(
            place.left,
            place.top,
            place.right,
            place.bottom,
            radius,
            radius,
            Path.Direction.CW,
        )
        return clip
    }

    /** The display's corner radius, where the note's corners rest under a back gesture. */
    private fun displayCorner(): Float {
        if (Build.VERSION.SDK_INT < 31) return 0f
        val corner = rootWindowInsets?.getRoundedCorner(RoundedCorner.POSITION_TOP_LEFT)
        return corner?.radius?.toFloat() ?: 0f
    }
}

/**
 * The [stage] without a board under it, for a [note] opened from outside the app. What [notices]
 * would say on the board they say here.
 */
@Composable
internal fun NoteAlone(stage: NoteStage, notices: Notices, note: @Composable () -> Unit) {
    val floor = remember { StageFloor(stage) }
    AndroidView({ floor }, Modifier.fillMaxSize())
    DisposableEffect(floor) {
        notices.onBoard { floor.snackbars }
        onDispose {}
    }
    note()
}

@SuppressLint("ViewConstructor")
private class StageFloor(stage: NoteStage) : FrameLayout(stage.context) {
    val snackbars = CoordinatorLayout(context)

    init {
        addView(snackbars, LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
        addView(stage)
    }

    override fun dispatchApplyWindowInsets(insets: WindowInsets): WindowInsets =
        super.dispatchApplyWindowInsets(insets).also { layOutAgain() }
}

/**
 * The system tells the insets of a frame between measuring and laying it out. A view that Compose
 * places still has its own layout to do then, so a view inside that asks for a new one gets no
 * further than there. Without a word to Compose it would wait for ever.
 */
internal fun ViewGroup.layOutAgain() {
    if (children.any(View::isLayoutRequested)) (parent as View).requestLayout()
}

/** Where the card is in the window. Its place on the board counts even while it is absent. */
private fun BoardCard.bounds(): Rect? {
    if (!isAttachedToWindow || width == 0 || height == 0) return null
    val at = IntArray(2).also(::getLocationInWindow)
    return Rect(Offset(at[0].toFloat(), at[1].toFloat()), Size(width.toFloat(), height.toFloat()))
}
