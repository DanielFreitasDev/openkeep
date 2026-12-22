package dev.openkeep.android

import android.os.Build
import android.view.RoundedCorner
import androidx.activity.BackEventCompat
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.toRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.toSize
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch

/**
 * Opens and closes notes the way Keep does. The board stays composed underneath; the editor lives
 * in [NoteOverlay] on top of it. A note with a card on the board grows out of that card and shrinks
 * back into it (Material's container transform); one without a card, such as a new note, fades
 * through. The predictive back gesture shrinks the editor under the finger first.
 */
@Stable
internal class NoteStage {
    /** A card on the board: where it is and a live picture of it. */
    class Card(val layer: GraphicsLayer) {
        var coordinates: LayoutCoordinates? = null

        fun bounds(): Rect? =
            coordinates
                ?.takeIf { it.isAttached }
                ?.let { it.findRootCoordinates().localBoundingBoxOf(it, clipBounds = false) }
                ?.takeIf { it.width > 0 && it.height > 0 }
    }

    internal class Run(
        val entering: Boolean,
        val card: Card?,
        val start: Rect,
        val end: Rect,
        val startRadius: Float,
        val endRadius: Float,
        /** The container left the predictive back preview, which drops the note's content. */
        val emptied: Boolean,
    )

    internal class Preview(val event: BackEventCompat, val startY: Float)

    val cards = HashMap<String, Card>()

    /** The note on stage: opening, open or closing. */
    var shown by mutableStateOf<String?>(null)
        private set

    /** The card the editor stands in for; the board leaves its place empty. */
    var hidden by mutableStateOf<String?>(null)
        private set

    /** True while the editor covers the board completely. */
    var covering by mutableStateOf(false)
        private set

    internal var run by mutableStateOf<Run?>(null)
        private set

    /** Whether a note is on its way back to the board. Until it is there no other one opens. */
    val closing
        get() = run?.entering == false

    internal var preview by mutableStateOf<Preview?>(null)
    internal val release = Animatable(1f)
    internal var size = Size.Zero
    internal var restingRadius = 0f
    internal var previewRadius = 0f
    internal var edgeGap = 0f
    internal var maxShift = 0f
    internal var cardRadius = 0f

    private val time = Animatable(0f)
    private var ease: Easing = Emphasized

    /** The running transition's eased progress. Read it while drawing only. */
    internal val progress
        get() = ease.transform(time.value)

    internal fun frame(run: Run) =
        containerTransform(
            progress,
            run.start,
            run.end,
            run.startRadius,
            run.endRadius,
            run.entering,
        )

    /** Puts [id] on stage at once, as Keep does for notes opened from outside the app. */
    fun present(id: String?) {
        shown = id
        hidden = null
        run = null
        preview = null
        covering = id != null
    }

    /** Opens [id] out of its card, or fades it through when it has none or is a [new] note. */
    suspend fun open(id: String, new: Boolean = false) {
        val card = if (new) null else cards[id]
        val from = card?.bounds()
        shown = id
        covering = false
        preview = null
        run =
            if (card != null && from != null)
                Run(true, card, from, size.toRect(), cardRadius, 0f, emptied = false)
            else Run(true, null, Rect.Zero, Rect.Zero, 0f, 0f, emptied = false)
        hidden = if (from != null) id else null
        // The editor's first composition is heavy; start the clock on the frame after it.
        time.snapTo(0f)
        withFrameNanos {}
        play(if (from != null) NOTE_OPEN_MS else NOTE_FADE_MS)
        run = null
        covering = true
    }

    suspend fun close() {
        val id = shown ?: return
        val held = preview?.let { current(it) }
        covering = false
        // The board may still be laying the note out where it belongs now.
        withFrameNanos {}
        val card = cards[id]
        val to = card?.bounds()
        val from = held?.bounds(size) ?: size.toRect()
        run =
            if (card != null && to != null)
            // Keep rounds the leaving editor to the preview's corners with or without the gesture.
            Run(false, card, from, to, previewRadius, cardRadius, held != null)
            else Run(false, null, from, Rect.Zero, 0f, 0f, held != null)
        hidden = if (to != null) id else null
        preview = null
        play(if (to != null) NOTE_CLOSE_MS else NOTE_FADE_MS)
        run = null
        hidden = null
        shown = null
    }

    private suspend fun play(millis: Int) {
        time.snapTo(0f)
        time.animateTo(1f, tween(millis, easing = LinearEasing))
    }

    internal fun current(preview: Preview): BackPreview {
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

    /** Lets go of the preview: Keep springs the editor back in 100 ms. */
    internal suspend fun cancelPreview() {
        release.snapTo(1f)
        release.animateTo(0f, tween(100, easing = AccelerateDecelerate))
        preview = null
        release.snapTo(1f)
    }
}

internal val LocalNoteStage = compositionLocalOf<NoteStage?> { null }

/** Registers a card so its note can grow out of it, and leaves its place empty meanwhile. */
internal fun Modifier.noteCard(id: String): Modifier = composed {
    val stage = LocalNoteStage.current ?: return@composed this
    val layer = rememberGraphicsLayer()
    val card = remember(id, layer) { NoteStage.Card(layer) }
    DisposableEffect(id, card) {
        stage.cards[id] = card
        onDispose { if (stage.cards[id] === card) stage.cards.remove(id) }
    }
    onPlaced { card.coordinates = it }
        .drawWithContent {
            layer.record { this@drawWithContent.drawContent() }
            if (stage.hidden != id) drawLayer(layer)
        }
}

/** The full-window box that holds the board and the [NoteOverlay]; it measures the stage. */
internal fun Modifier.noteStage(stage: NoteStage): Modifier = composed {
    val density = LocalDensity.current
    SideEffect {
        with(density) {
            stage.edgeGap = 8.dp.toPx()
            stage.maxShift = 24.dp.toPx()
            stage.previewRadius = 28.dp.toPx()
            stage.cardRadius = 12.dp.toPx()
        }
    }
    onSizeChanged { stage.size = it.toSize() }
}

/**
 * The board under the stage: it fades out as a new note opens and back in after it, and is neither
 * drawn nor announced while an editor covers it.
 */
internal fun Modifier.behindNote(stage: NoteStage): Modifier =
    graphicsLayer {
            val run = stage.run
            if (run == null || run.card != null) return@graphicsLayer
            val fade = FadeThrough(stage.progress)
            if (run.entering) alpha = fade.outgoing
            else {
                alpha = fade.incoming
                scaleX = fade.scale
                scaleY = fade.scale
            }
        }
        .drawWithContent { if (!stage.covering || stage.preview != null) drawContent() }
        .then(if (stage.covering) Modifier.clearAndSetSemantics {} else Modifier)

/**
 * The editor's layer above the board. [fill] is the note's color, all that remains of the editor
 * once a predictive back gesture commits. [back] closes the note.
 */
@Composable
internal fun NoteOverlay(
    stage: NoteStage,
    fill: Color,
    back: () -> Unit,
    content: @Composable () -> Unit,
) {
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    val leave by rememberUpdatedState(back)
    val background by rememberUpdatedState(fill)
    // Always on: back during the opening closes the note, and during the closing does nothing.
    PredictiveBackHandler { events ->
        var first: BackEventCompat? = null
        try {
            events.collect { event ->
                if (stage.run != null) return@collect
                val start =
                    first
                        ?: event.also {
                            first = it
                            stage.restingRadius = view.displayCorner()
                        }
                stage.preview = NoteStage.Preview(event, start.touchY)
            }
            leave()
        } catch (e: CancellationException) {
            if (stage.preview != null) scope.launch { stage.cancelPreview() }
            throw e
        }
    }
    val clip = remember { Path() }
    // Only the drawing shrinks and moves: as in Keep, touches meet a full-size editor while it
    // opens. While it closes it is laid out beside the window, so they go to the board.
    Box(
        Modifier.fillMaxSize()
            .layout { measurable, constraints ->
                val placeable = measurable.measure(constraints)
                layout(placeable.width, placeable.height) {
                    placeable.place(if (stage.closing) placeable.width * ASIDE else 0, 0)
                }
            }
            .drawWithContent {
                val run = stage.run
                val preview = stage.preview
                fun editor(at: Rect) =
                    translate(at.left, at.top) {
                        scale(at.width / size.width, Offset.Zero) {
                            this@drawWithContent.drawContent()
                        }
                    }
                translate(if (stage.closing) -size.width * ASIDE else 0f) {
                    when {
                        run != null && run.card != null -> {
                            val frame = stage.frame(run)
                            val at = frame.container
                            drawRect(Color.Black, alpha = frame.scrim)
                            clip.rewind()
                            clip.addRoundRect(RoundRect(at, CornerRadius(frame.radius)))
                            clipPath(clip) {
                                translate(at.left, at.top) {
                                    scale(
                                        if (run.entering) frame.startScale else frame.endScale,
                                        Offset.Zero,
                                    ) {
                                        if (!run.card.layer.isReleased) drawLayer(run.card.layer)
                                    }
                                }
                                if (run.emptied)
                                    drawRect(
                                        background,
                                        at.topLeft,
                                        at.size,
                                        alpha = frame.startAlpha,
                                    )
                                else editor(at)
                            }
                        }
                        // No card to return to: what the gesture left behind fades away.
                        run != null && run.emptied ->
                            drawRect(
                                background,
                                run.start.topLeft,
                                run.start.size,
                                alpha = FadeThrough(stage.progress).outgoing,
                            )
                        run != null && run.entering ->
                            scale(FadeThrough(stage.progress).scale) {
                                this@drawWithContent.drawContent()
                            }
                        preview != null -> {
                            val held = stage.current(preview)
                            val pull = stage.release.value
                            if (pull == 1f) drawRect(Color.Black, alpha = NOTE_SCRIM)
                            val bounds =
                                BackPreview(mix(1f, held.scale, pull), held.offset * pull, 0f)
                                    .bounds(size)
                            val radius =
                                mix(stage.restingRadius, held.radius, pull) * bounds.width /
                                    size.width
                            clip.rewind()
                            clip.addRoundRect(RoundRect(bounds, CornerRadius(radius)))
                            clipPath(clip) { editor(bounds) }
                        }
                        else -> this@drawWithContent.drawContent()
                    }
                }
            }
    ) {
        Box(
            Modifier.fillMaxSize().graphicsLayer {
                val run = stage.run ?: return@graphicsLayer
                alpha =
                    if (run.card != null)
                        stage.frame(run).run { if (run.entering) endAlpha else startAlpha }
                    else
                        FadeThrough(stage.progress).run { if (run.entering) incoming else outgoing }
            }
        ) {
            content()
        }
    }
}

/** How many window widths to the side the closing editor is laid out. */
private const val ASIDE = 2

/** The display's corner radius, where the editor's corners rest under a back gesture. */
private fun android.view.View.displayCorner(): Float {
    if (Build.VERSION.SDK_INT < 31) return 0f
    return rootWindowInsets?.getRoundedCorner(RoundedCorner.POSITION_TOP_LEFT)?.radius?.toFloat()
        ?: 0f
}
