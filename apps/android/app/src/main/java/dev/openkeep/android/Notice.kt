package dev.openkeep.android

import android.view.ViewGroup
import android.widget.TextView
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.coordinatorlayout.widget.CoordinatorLayout
import com.google.android.material.R as MaterialR
import com.google.android.material.snackbar.BaseTransientBottomBar.BaseCallback.DISMISS_EVENT_CONSECUTIVE
import com.google.android.material.snackbar.Snackbar

/**
 * Keep's snackbars, which are the library's. One shows at a time: a new one waits for the one on
 * screen to fade out. What a snackbar announces shows only once it has faded in completely, or when
 * it never gets that far.
 */
internal class Notices {
    /** The views the snackbars of the board and of the open note appear in. */
    private var board: (() -> ViewGroup)? = null
    private var editor: ViewGroup? = null

    /** The latest one that leaves by itself. */
    private var passing: Snackbar? = null

    /** What stays on the board for as long as it is true, and comes back after any other. */
    private var lasting: String? = null
    private var held: Snackbar? = null

    /** What the latest snackbar announced, while it has yet to show. */
    private var announced: (() -> Unit)? = null

    fun show(
        text: String,
        action: String? = null,
        inEditor: Boolean = false,
        shown: () -> Unit = {},
        act: () -> Unit = {},
    ) {
        // The library drops a snackbar that waits for its turn when yet another one comes.
        announced?.invoke()
        val host = if (inEditor) editor else board?.invoke()
        if (host == null) return shown()
        var pending: (() -> Unit)? = shown
        val carryOut = {
            pending?.also { pending = null }?.invoke()
            Unit
        }
        announced = carryOut
        passing =
            Snackbar.make(host, text, NOTICE_MS).apply {
                if (action != null) setAction(action) { act() }
                addCallback(
                    object : Snackbar.Callback() {
                        override fun onShown(bar: Snackbar) {
                            carryOut()
                            if (!bar.context.exploredByTouch()) return
                            bar.view.isFocusableInTouchMode = true
                            bar.view.requestFocus()
                        }

                        override fun onDismissed(bar: Snackbar, event: Int) {
                            carryOut()
                            if (event != DISMISS_EVENT_CONSECUTIVE) stay()
                        }
                    }
                )
                display()
            }
    }

    /** Shows [text] on the board until [release]. */
    fun hold(text: String) {
        lasting = text
        stay()
    }

    fun release() {
        lasting = null
        held?.dismiss()
        held = null
    }

    private fun stay() {
        val text = lasting ?: return
        val host = board?.invoke() ?: return
        held = Snackbar.make(host, text, Snackbar.LENGTH_INDEFINITE).apply { display() }
    }

    /** Takes away what would leave by itself: the user has turned to something else. */
    fun leave() {
        passing?.dismiss()
        passing = null
    }

    /** From now on the board's snackbars appear in the view that [host] prepares. */
    fun onBoard(host: () -> ViewGroup) {
        board = host
        stay()
    }

    fun inEditor(host: ViewGroup) {
        editor = host
    }

    fun outOfEditor(host: ViewGroup) {
        if (editor === host) editor = null
    }

    private fun Snackbar.display() {
        view.findViewById<TextView>(MaterialR.id.snackbar_text).maxLines = 10
        show()
    }
}

/** Where the open note's snackbars appear: over [lift] of controls at the bottom of the window. */
@Composable
internal fun NoticeHost(notices: Notices, lift: Dp, modifier: Modifier = Modifier) {
    val context = boardContext()
    key(context) {
        val host = remember { CoordinatorLayout(context) }
        DisposableEffect(host) {
            notices.inEditor(host)
            onDispose { notices.outOfEditor(host) }
        }
        Box(
            modifier.fillMaxSize().padding(bottom = lift).navigationBarsPadding(),
            Alignment.BottomCenter,
        ) {
            // No taller than a snackbar: a screen reader does not see what a view covers.
            AndroidView({ host }, Modifier.fillMaxWidth())
        }
    }
}

/** Keep leaves its snackbars up for eight seconds. */
private const val NOTICE_MS = 8000
