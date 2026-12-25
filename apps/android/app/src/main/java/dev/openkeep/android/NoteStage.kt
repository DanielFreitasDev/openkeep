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
 * What the open note is on. It comes and goes the way Keep's does, which is not the same
 * [over the board][CoverStage] and [beside it][PaneStage].
 */
@SuppressLint("ViewConstructor")
internal abstract class NoteStage(look: BoardContext) : FrameLayout(look) {
    /** The note on stage: opening, open or closing. */
    var shown by mutableStateOf<String?>(null)
        protected set

    /** The card the note stands in for; the board leaves its place empty. */
    open val hidden: String? = null

    /** Whether the note covers the board completely. */
    open val covering = false

    /** Whether the note is leaving. */
    abstract val closing: Boolean

    /** Whether the board is to be out of reach for as long as the note does not leave. */
    abstract val covers: Boolean

    /** Whether the note has the window to itself, where that is not always so. */
    open val full: Boolean? = null

    /** The color of the note: all that remains of it once a predictive back gesture commits. */
    var fill = Color.TRANSPARENT

    /** What the board is in, if there is one. */
    var board: ViewGroup? = null

    /** All of the screen, with the drawer. */
    var screen: View? = null

    /** What takes the screens that cover the board as well as the note. */
    open val over: ViewGroup
        get() = this

    /** Whether another screen lies over the stage and the board. */
    var covered = false
        set(on) {
            field = on
            reach()
        }

    /** What waits for the view of the note that is [shown]. */
    private var arrival: (() -> Unit)? = null
    private var insets: WindowInsets? = null

    override fun dispatchApplyWindowInsets(insets: WindowInsets): WindowInsets {
        this.insets = insets
        return super.dispatchApplyWindowInsets(insets)
    }

    /** Puts the view of the note that is [shown] on stage. */
    fun enter(view: View) {
        addView(view)
        // The window only tells them again when they change.
        insets?.let(view::dispatchApplyWindowInsets)
        // Whoever goes by keys alone would be left on a card under the note. One beside it is fine.
        if (covers && !isInTouchMode) view.requestFocus()
        arrival?.invoke()
        arrival = null
    }

    /** Takes [view] off the stage: its note is closed, or gives way to another. */
    open fun leave(view: View) = removeView(view)

    /**
     * Puts [id] on stage at once, as Keep does for notes opened from outside the app, and returns
     * when its view is there.
     */
    open suspend fun present(id: String) {
        val there = shown == id && isNotEmpty()
        shown = id
        settle()
        if (there) return
        suspendCancellableCoroutine { wait ->
            arrival = { wait.resume(Unit) }
            wait.invokeOnCancellation { arrival = null }
        }
    }

    /** Takes the note off the stage at once. */
    open fun clear() {
        shown = null
        settle()
    }

    /** Opens [id], which may be a [new] note. */
    abstract suspend fun open(id: String, new: Boolean = false)

    abstract suspend fun close()

    /** Holds the note where the predictive back gesture that began with [first] has it. */
    open fun hold(event: BackEventCompat, first: BackEventCompat) = Unit

    /** Lets go of the note. */
    open fun release() = Unit

    /** Has keys and screen readers find what is on top. A note that leaves no longer is. */
    fun reach() {
        reachable = !covered && !closing
        // For the moment nothing else can have the focus, so the screen as a whole gets it.
        if (closing && (hasFocus() || covers && !isInTouchMode)) screen?.requestFocus()
        board?.reachable = !covered && (!covers || closing)
    }

    /** Leaves the stage as it is, without any motion. */
    protected abstract fun settle()

    /**
     * Runs [step] from 0 to 1 for as long as [ready] says, which is called just before the first
     * frame that has everything in its place. Until then the note may still have to get [there].
     */
    protected suspend fun play(there: Boolean, step: (Float) -> Unit, ready: () -> Int) =
        suspendCancellableCoroutine<Unit> { wait ->
            var clock: Animator? = null
            var frame: OneShotPreDrawListener? = null
            val start = {
                frame = doOnPreDraw {
                    clock =
                        clock(ready(), step).apply {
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

    protected fun clock(millis: Int, step: (Float) -> Unit): Animator =
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = millis.toLong()
            interpolator = LinearInterpolator()
            addUpdateListener { step(it.animatedValue as Float) }
        }

    // As in Keep, touches meet a full-size note while it opens, whatever shows of it by then.
    // While it closes they go to the board.
    override fun dispatchTouchEvent(event: MotionEvent) =
        !closing && super.dispatchTouchEvent(event)
}

/**
 * The stage over the board and under the board's drawer. A note with a card on the board grows out
 * of that card and shrinks back into it (Material's container transform); one without a card, such
 * as a new note, fades through. The predictive back gesture shrinks the note under the finger
 * first.
 */
@SuppressLint("ViewConstructor")
internal class CoverStage(look: BoardContext) : NoteStage(look) {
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

    override var hidden by mutableStateOf<String?>(null)
        private set

    override var covering by mutableStateOf(false)
        private set

    override val covers
        get() = shown != null

    private var run: Run? = null
    private var preview: Preview? = null

    /** The progress of [run], eased, and how much of [preview] is left. */
    private var progress = 0f
    private var held = 1f

    override val closing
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

    private var releasing: Animator? = null

    override suspend fun present(id: String) {
        hidden = null
        covering = true
        super.present(id)
    }

    override fun clear() {
        hidden = null
        covering = false
        super.clear()
    }

    /** Opens [id] out of its card, or fades it through when it has none or is a [new] note. */
    override suspend fun open(id: String, new: Boolean) {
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
        play(there, ::move) { if (from != null) NOTE_OPEN_MS else NOTE_FADE_MS }
        covering = true
        settle()
    }

    override suspend fun close() {
        val id = shown ?: return
        covering = false
        // By then the board has laid the note out where it belongs now.
        play(there = true, ::move) {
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

    /** What lies under the note is not drawn while the note covers it. */
    override fun settle() {
        run = null
        preview = null
        reach()
        board?.look(if (covering) 0f else 1f)
        invalidate()
    }

    private fun move(to: Float) = advance(Emphasized.transform(to))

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

    /** As in Keep a note without a board under it stays, for there is nothing to show behind it. */
    override fun hold(event: BackEventCompat, first: BackEventCompat) {
        if (run != null || board == null) return
        if (event === first) restingRadius = displayCorner()
        releasing?.cancel()
        held = 1f
        preview = Preview(event, first.touchY)
        board?.look(1f)
        invalidate()
    }

    /** Keep springs the note back in 100 ms. */
    override fun release() {
        if (preview == null) return
        releasing =
            clock(100) {
                    held = 1f - AccelerateDecelerate.transform(it)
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
