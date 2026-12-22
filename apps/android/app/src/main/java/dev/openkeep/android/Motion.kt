package dev.openkeep.android

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sign
import kotlin.math.sin

/*
 * The curves and container math Keep 5.26 animates with, read from its theme and from the
 * Material Components and platform classes it uses, then checked against its live view tree.
 * Nothing here touches the UI, so MotionTest pins the numbers.
 */

/** Android's default interpolator (AccelerateDecelerateInterpolator). */
internal val AccelerateDecelerate = Easing { x -> (cos((x + 1) * PI) / 2 + .5).toFloat() }

/** Android's DecelerateInterpolator. */
internal val Decelerate = Easing { x -> 1f - (1f - x) * (1f - x) }

/** Android's fast_out_slow_in. */
internal val FastOutSlowIn = CubicBezierEasing(.4f, 0f, .2f, 1f)

internal val EmphasizedAccelerate = CubicBezierEasing(.3f, 0f, .8f, .15f)
internal val EmphasizedDecelerate = CubicBezierEasing(.05f, .7f, .1f, 1f)

/** Material 3's emphasized curve: the path `C .05,0 .133,.06 .167,.4 C .208,.82 .25,1 1,1`. */
internal val Emphasized = Easing { x ->
    if (x < 1f / 6) .4f * EmphasizedAccelerate.transform(x * 6)
    else .4f + .6f * EmphasizedDecelerate.transform((x - 1f / 6) * 1.2f)
}

/** The curve Material runs the predictive back progress through. */
internal val BackProgress = CubicBezierEasing(.1f, .1f, 0f, 1f)

internal const val NOTE_OPEN_MS = 500
internal const val NOTE_CLOSE_MS = 400

/** Opening or closing a note that has no card on the board (a new note, a deleted one). */
internal const val NOTE_FADE_MS = 450

/** The board dims to #52000000 behind a note. */
internal const val NOTE_SCRIM = 0x52 / 255f

internal fun mix(from: Float, to: Float, at: Float) = from + (to - from) * at

/** How far [at] is between [from] and [to], from 0 to 1. */
internal fun span(at: Float, from: Float, to: Float) = ((at - from) / (to - from)).coerceIn(0f, 1f)

/** One frame of a container transform; the contents share [container]'s left and top. */
internal class TransformFrame(
    val container: Rect,
    val radius: Float,
    val startScale: Float,
    val endScale: Float,
    val startAlpha: Float,
    val endAlpha: Float,
    val scrim: Float,
)

/**
 * Material's container transform at [progress] (already eased), fitted to the width as Keep's is:
 * both contents scale to the container's width from its top edge, and the taller one is cropped
 * from the bottom. [entering] is the small to large direction, which fades the end content in over
 * the first quarter; leaving fades the start content out from 60 % to 90 %.
 */
internal fun containerTransform(
    progress: Float,
    start: Rect,
    end: Rect,
    startRadius: Float,
    endRadius: Float,
    entering: Boolean,
): TransformFrame {
    val width = mix(start.width, end.width, progress)
    val startScale = width / start.width
    val endScale = width / end.width
    val startHeight = start.height * startScale
    val endHeight = end.height * endScale
    val mask = if (entering) progress else span(progress, 0f, .9f)
    val height = mix(startHeight, endHeight, mask)
    val left = mix(start.center.x, end.center.x, progress) - width / 2
    val top = mix(start.top, end.top, progress)
    val shape = if (entering) span(progress, 0f, .75f) else span(progress, .3f, .9f)
    return TransformFrame(
        container = Rect(Offset(left, top), Size(width, height)),
        radius = mix(startRadius * startScale, endRadius * endScale, shape),
        startScale = startScale,
        endScale = endScale,
        startAlpha = if (entering) 1f else 1f - span(progress, .6f, .9f),
        endAlpha = if (entering) span(progress, 0f, .25f) else 1f,
        scrim = NOTE_SCRIM * if (entering) progress else 1f - progress,
    )
}

/**
 * Material's fade through at [progress] (already eased): out by 35 %, then in, growing from 92 %.
 */
internal class FadeThrough(progress: Float) {
    val outgoing = 1f - span(progress, 0f, .35f)
    val incoming = span(progress, .35f, 1f)
    val scale = mix(.92f, 1f, progress)
}

/** Where the predictive back gesture holds a full-screen container (Material's main container). */
internal class BackPreview(val scale: Float, val offset: Offset, val radius: Float) {
    fun bounds(size: Size): Rect {
        val scaled = size * scale
        return Rect(
            Offset((size.width - scaled.width) / 2, (size.height - scaled.height) / 2) + offset,
            scaled,
        )
    }
}

/**
 * [progress] is the system's raw progress, [fromLeft] the swiped edge and [travel] how far the
 * finger moved vertically. [edgeGap] is 8 dp and [maxShift] 24 dp in Material.
 */
internal fun backPreview(
    progress: Float,
    fromLeft: Boolean,
    travel: Float,
    size: Size,
    edgeGap: Float,
    maxShift: Float,
    restingRadius: Float,
    radius: Float,
): BackPreview {
    val eased = BackProgress.transform(progress.coerceIn(0f, 1f))
    val scale = 1f - .1f * eased
    val x = max(0f, (size.width - .9f * size.width) / 2 - edgeGap) * eased
    val room = min(max(0f, (size.height - scale * size.height) / 2 - edgeGap), maxShift)
    val y = abs(travel) / size.height * room * sign(travel)
    return BackPreview(scale, Offset(if (fromLeft) x else -x, y), mix(restingRadius, radius, eased))
}

/** ViewDragHelper's quintic ease-out: how drawers and swiped snackbars come to rest. */
internal val Settle = Easing { x -> 1f + (x - 1f) * (x - 1f) * (x - 1f) * (x - 1f) * (x - 1f) }

/**
 * How long ViewDragHelper takes to settle something released [delta] px from its rest at [velocity]
 * px/s, in a parent [width] px wide with [range] px of travel. Slower than [slowest] counts as
 * standing still.
 */
internal fun settleMillis(
    delta: Float,
    velocity: Float,
    width: Float,
    range: Float,
    slowest: Float,
    fastest: Float,
): Int {
    if (delta == 0f) return 0
    val speed = abs(velocity).let { if (it < slowest) 0f else min(it, fastest) }
    val millis =
        if (speed > 0) {
            val reach = sin((min(1f, abs(delta) / width) - .5f) * .3f * PI.toFloat() / 2)
            4 * (1000 * (width / 2 + width / 2 * reach) / speed).roundToInt()
        } else ((abs(delta) / range + 1) * 256).toInt()
    return min(millis, 600)
}
