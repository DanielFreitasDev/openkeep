package dev.openkeep.android

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.dismiss
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Keep's snackbars. One shows at a time: a new one waits for the one on screen to fade out.
 * [Notice.shown] runs once the snackbar has faded in completely, which is when Keep carries out the
 * archiving or trashing the snackbar announces.
 */
@Stable
internal class Notices {
    class Notice(
        val text: String,
        val action: String?,
        /** Whether it belongs to the open note rather than to the board. */
        val inEditor: Boolean,
        val shown: () -> Unit,
        val act: () -> Unit,
    ) {
        internal var done = false
    }

    internal var current by mutableStateOf<Notice?>(null)
    private var next: Notice? = null

    /** Set when the snackbar on screen has to leave: its time is up or another one waits. */
    internal var leaving by mutableStateOf(false)

    fun show(
        text: String,
        action: String? = null,
        inEditor: Boolean = false,
        shown: () -> Unit = {},
        act: () -> Unit = {},
    ) {
        val notice = Notice(text, action, inEditor, shown, act)
        if (current == null) current = notice
        else {
            next?.finish()
            next = notice
            leaving = true
        }
    }

    /** Opening a note takes the board's snackbar away. */
    fun leaveBoard() {
        if (current?.inEditor == false) leaving = true
    }

    internal fun gone() {
        current?.finish()
        leaving = false
        current = next
        next = null
    }

    internal fun Notice.finish() {
        if (done) return
        done = true
        shown()
    }
}

/**
 * Where a screen's snackbars appear: over [lift] of controls at the bottom of the window, above the
 * navigation bar. The board and the editor each have a host. The numbers are Material's View
 * snackbar as Keep's theme sets it up.
 */
@Composable
internal fun NoticeHost(
    notices: Notices,
    lift: Dp,
    modifier: Modifier = Modifier,
    inEditor: Boolean = false,
) {
    val notice = notices.current?.takeIf { it.inEditor == inEditor } ?: return
    if (inEditor)
        DisposableEffect(notice) { onDispose { if (notices.current === notice) notices.gone() } }
    Box(
        modifier
            .fillMaxSize()
            .padding(bottom = lift)
            .navigationBarsPadding()
            // The editor's bottom bar covers the snackbar's shadow.
            .then(if (inEditor) Modifier.clipToBounds() else Modifier),
        Alignment.BottomCenter,
    ) {
        key(notice) { Snackbar(notices, notice) }
    }
}

@Composable
private fun Snackbar(notices: Notices, notice: Notices.Notice) {
    val theme = MaterialTheme.colorScheme
    val configuration = LocalViewConfiguration.current
    val margins = with(LocalDensity.current) { 16.dp.toPx() }
    val scale = remember { Animatable(.8f) }
    val fade = remember { Animatable(0f) }
    var drag by remember { mutableFloatStateOf(0f) }
    var width by remember { mutableIntStateOf(1) }
    var lines by remember { mutableIntStateOf(1) }
    var shown by remember { mutableStateOf(false) }
    var touched by remember { mutableStateOf(false) }
    val direction = if (LocalLayoutDirection.current == LayoutDirection.Rtl) -1 else 1
    val accessibility = LocalAccessibilityManager.current
    LaunchedEffect(Unit) {
        try {
            launch { scale.animateTo(1f, tween(NOTICE_IN_MS, easing = Emphasized)) }
            fade.animateTo(1f, tween(NOTICE_IN_MS, easing = Emphasized))
        } finally {
            with(notices) { notice.finish() }
        }
        shown = true
    }
    // A finger on the snackbar stops its clock; letting go starts it over.
    if (shown && !touched)
        LaunchedEffect(Unit) {
            delay(
                accessibility?.calculateRecommendedTimeoutMillis(
                    NOTICE_MS,
                    true,
                    true,
                    notice.action != null,
                ) ?: NOTICE_MS
            )
            notices.leaving = true
        }
    if (notices.leaving)
        LaunchedEffect(Unit) {
            fade.animateTo(0f, tween(NOTICE_OUT_MS, easing = Emphasized))
            notices.gone()
        }
    Row(
        Modifier.padding(8.dp)
            .fillMaxWidth()
            .onSizeChanged { width = it.width }
            .pointerInput(Unit) {
                awaitPointerEventScope {
                    while (true) touched =
                        awaitPointerEvent(PointerEventPass.Initial).changes.any { it.pressed }
                }
            }
            .draggable(
                rememberDraggableState {
                    drag = if (direction > 0) maxOf(0f, drag + it) else minOf(0f, drag + it)
                },
                Orientation.Horizontal,
                onDragStopped = { velocity ->
                    val flung = abs(velocity) >= configuration.minimumFlingVelocity
                    val away = if (flung) velocity * direction > 0 else abs(drag) >= width / 2f
                    val rest = if (away) width.toFloat() * direction else 0f
                    val millis =
                        settleMillis(
                            rest - drag,
                            velocity,
                            width + margins,
                            width.toFloat(),
                            configuration.minimumFlingVelocity,
                            configuration.maximumFlingVelocity,
                        )
                    animate(drag, rest, animationSpec = tween(millis, easing = Settle)) { at, _ ->
                        drag = at
                    }
                    if (away) notices.gone()
                },
            )
            .graphicsLayer {
                translationX = drag
                // Swiping fades the snackbar from a tenth to six tenths of its width.
                alpha = fade.value * (1 - span(drag * direction / width, .1f, .6f))
                scaleX = scale.value
                scaleY = scale.value
                shadowElevation = 6.dp.toPx()
                shape = RoundedCornerShape(4.dp)
                clip = true
            }
            .background(theme.inverseSurface)
            .semantics {
                liveRegion = LiveRegionMode.Polite
                dismiss {
                    notices.leaving = true
                    true
                }
            }
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            notice.text,
            Modifier.weight(1f)
                .padding(horizontal = 8.dp, vertical = if (lines > 1) 16.dp else 14.dp),
            color = theme.inverseOnSurface,
            style = keepStyle(14f, lineHeight = 20f, tracking = .25f / 14),
            maxLines = 10,
            overflow = TextOverflow.Ellipsis,
            onTextLayout = { lines = it.lineCount },
        )
        if (notice.action != null)
            TextButton(
                {
                    if (!notices.leaving) {
                        notice.act()
                        notices.leaving = true
                    }
                },
                Modifier.heightIn(min = 49.5.dp),
                contentPadding = PaddingValues(horizontal = 16.dp),
            ) {
                Text(
                    notice.action,
                    color = theme.inversePrimary,
                    style = keepStyle(14f, 500, lineHeight = 20f),
                )
            }
    }
}

/** Material's motionDurationLong2 and motionDurationMedium1, on the emphasized curve. */
private const val NOTICE_IN_MS = 500
private const val NOTICE_OUT_MS = 250

/** Keep leaves its snackbars up for eight seconds. */
private const val NOTICE_MS = 8000L
