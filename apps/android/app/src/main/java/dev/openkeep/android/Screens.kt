package dev.openkeep.android

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.animation.AnimationUtils
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.children
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.ViewModelProvider

/**
 * One of Keep's full screens over everything else in [window]. It slides in and out, unless it is
 * to be [still]. A large window on its side has the [screen] in a column instead, over a veil that
 * leads back.
 */
internal class Cover(
    private val window: ViewGroup,
    screen: ViewGroup,
    still: Boolean,
    close: () -> Unit,
) {
    private val framed = window.resources.getBoolean(R.bool.screens_framed)
    private val slides = !framed && !still
    private val view = if (framed) frame(screen, close) else screen

    private fun frame(screen: ViewGroup, close: () -> Unit): View {
        val frame =
            LayoutInflater.from(screen.context).inflate(R.layout.screen_frame, window, false)
        frame.findViewById<View>(R.id.frame_veil).setOnClickListener { close() }
        frame.findViewById<ViewGroup>(R.id.frame_column).addView(screen)
        return frame
    }

    /** Brings the screen in, or [back] at once after the device was turned. */
    fun enter(back: Boolean = false) {
        window.addView(view)
        window.requestApplyInsets()
        if (slides && !back)
            view.startAnimation(AnimationUtils.loadAnimation(window.context, R.anim.board_enter))
    }

    /** The window draws a screen until its animation is over, but no touch reaches it any more. */
    fun leave() {
        if (slides)
            view.startAnimation(AnimationUtils.loadAnimation(window.context, R.anim.board_leave))
        window.removeView(view)
    }
}

/** Shows [screen] over everything else in the window, for as long as it is composed. */
@Composable
internal fun ShowScreen(screen: ViewGroup, close: () -> Unit) {
    val activity = checkNotNull(LocalActivity.current) as FragmentActivity
    val closing by rememberUpdatedState(close)
    // Turning the device brings the screen back without the slide.
    var shown by rememberSaveable { mutableStateOf(false) }
    DisposableEffect(Unit) {
        val window: ViewGroup = activity.findViewById(android.R.id.content)
        val covered = window.children.filterIsInstance<ViewGroup>().toList()
        val beside = activity.resources.getBoolean(R.bool.board_beside_note)
        val shared = beside && ViewModelProvider(activity)[Divider::class.java].at != Snap.Board
        val cover = Cover(window, screen, still = shared) { closing() }
        cover.enter(back = shown)
        shown = true
        covered.forEach { it.reachable = false }
        val shortcuts = (activity as? MainActivity)?.shortcuts
        shortcuts?.covered = true
        onDispose {
            shortcuts?.covered = false
            // The window goes as well, and what has the focus in it is to have it in the next.
            if (activity.isChangingConfigurations) return@onDispose
            covered.forEach { it.reachable = true }
            Typing.stop(screen)
            cover.leave()
        }
    }
    BackHandler(onBack = close)
}

/** Keeps the [toolbar] of this screen and the [list] under it clear of what the system shows. */
internal fun ViewGroup.keepClear(toolbar: View, list: View) =
    ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
        val taken =
            insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
        toolbar.updateLayoutParams<ViewGroup.MarginLayoutParams> {
            leftMargin = taken.left
            rightMargin = taken.right
        }
        list.updatePadding(left = taken.left, right = taken.right, bottom = taken.bottom)
        insets
    }
