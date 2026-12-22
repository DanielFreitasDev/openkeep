package dev.openkeep.android

import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.background
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.graphics.Shape

/**
 * Keep opens a note by growing its card into the editor (a container transform) and shrinks
 * it back on close. Measured with a 10x animator scale: about 450-500 ms to open and 400 ms to
 * close, on a decelerating curve (half the change at 50 % of the time).
 */
internal val EmphasizedEasing = CubicBezierEasing(0.2f, 0f, 0f, 1f)
internal const val NOTE_OPEN_MS = 500
internal const val NOTE_CLOSE_MS = 400

@OptIn(ExperimentalSharedTransitionApi::class)
internal class NoteMotion(val shared: SharedTransitionScope, val visibility: AnimatedVisibilityScope, val opening: Boolean)

internal val LocalNoteMotion = compositionLocalOf<NoteMotion?> { null }

/** Shares a note's bounds between its card and its editor, clipped to [shape] in flight. */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
internal fun Modifier.noteBounds(id: String, shape: Shape): Modifier {
    val motion = LocalNoteMotion.current ?: return this
    val ms = if (motion.opening) NOTE_OPEN_MS else NOTE_CLOSE_MS
    return with(motion.shared) {
        this@noteBounds.sharedBounds(
            rememberSharedContentState("note-$id"),
            motion.visibility,
            enter = fadeIn(tween(ms / 2, easing = EmphasizedEasing)),
            exit = fadeOut(tween(ms / 2, easing = EmphasizedEasing)),
            boundsTransform = { _, _ -> tween(ms, easing = EmphasizedEasing) },
            // Keep scales a full-size editor (and card) instead of reflowing it in flight.
            resizeMode = SharedTransitionScope.ResizeMode.ScaleToBounds(
                androidx.compose.ui.layout.ContentScale.FillWidth, androidx.compose.ui.Alignment.TopCenter),
            clipInOverlayDuringTransition = OverlayClip(shape),
        )
    }
}

/** The board dims behind an opening note: black at 27 % (measured), with the transform. */
@Composable
internal fun NoteScrim() {
    val motion = LocalNoteMotion.current ?: return
    val ms = if (motion.opening) NOTE_OPEN_MS else NOTE_CLOSE_MS
    val alpha by motion.visibility.transition.animateFloat(
        { tween(ms, easing = EmphasizedEasing) }, label = "Note scrim",
    ) { if (it == androidx.compose.animation.EnterExitState.Visible) .27f else 0f }
    androidx.compose.foundation.layout.Box(
        Modifier.fillMaxSize()
            .background(androidx.compose.ui.graphics.Color.Black.copy(alpha = alpha))
    )
}
