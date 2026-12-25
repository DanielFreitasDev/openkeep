package dev.openkeep.android

import android.view.ViewGroup
import android.widget.TextView
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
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
    private var editor by mutableStateOf<ViewGroup?>(null)

    /** Whether there is an open note to show any in. */
    val hasEditor
        get() = editor != null

    /** Takes those of the open note if that has a pane of its own, also once it is closed. */
    var beside: ViewGroup? = null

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
        time: Int = NOTICE_MS,
        act: () -> Unit = {},
    ) {
        // The library drops a snackbar that waits for its turn when yet another one comes.
        announced?.invoke()
        val host = if (inEditor) beside ?: editor else board?.invoke()
        if (host == null) return shown()
        var pending: (() -> Unit)? = shown
        val carryOut = {
            pending?.also { pending = null }?.invoke()
            Unit
        }
        announced = carryOut
        passing =
            Snackbar.make(host, text, time).apply {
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

    /** Presses the button that undoes what the snackbar announced; false without one. */
    fun undo(): Boolean {
        val bar = passing?.takeIf { it.isShown } ?: return false
        val button: TextView = bar.view.findViewById(MaterialR.id.snackbar_action)
        return button.text == bar.context.getString(R.string.ed_undo) && button.callOnClick()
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
}

/** Keep leaves its snackbars up for eight seconds. */
internal const val NOTICE_MS = 8000

/** Shows a snackbar that has room for what other languages need to say the same. */
internal fun Snackbar.display() {
    view.findViewById<TextView>(MaterialR.id.snackbar_text).maxLines = 10
    show()
}
