package dev.openkeep.android

import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.text.Spanned
import android.view.View
import android.view.ViewTreeObserver
import android.view.inputmethod.InputMethodManager

/** Brings the keyboard in and out for the app's own fields, at the moments Keep does. */
internal object Typing {
    private val handler = Handler(Looper.getMainLooper())

    /** Puts the caret in [field] and asks for the keyboard, once the work at hand is done. */
    fun start(field: View) {
        // Of several fields that ask in one go, the last one gets it.
        handler.removeCallbacksAndMessages(null)
        handler.post {
            if (!field.hasFocus()) field.requestFocus()
            field.keyboard.showSoftInput(field, InputMethodManager.SHOW_IMPLICIT)
        }
    }

    fun stop(view: View) {
        view.keyboard.hideSoftInputFromWindow(view.windowToken, 0)
    }

    private val View.keyboard
        get() = context.getSystemService(InputMethodManager::class.java)
}

/** Runs [work] once, as soon as the window of this view gets the focus or loses it. */
internal fun View.onWindowFocus(work: () -> Unit) =
    viewTreeObserver.addOnWindowFocusChangeListener(
        object : ViewTreeObserver.OnWindowFocusChangeListener {
            override fun onWindowFocusChanged(focused: Boolean) {
                viewTreeObserver.removeOnWindowFocusChangeListener(this)
                work()
            }
        }
    )

/** Stops at the longest name a label may have, and tells [full] when that begins and ends. */
internal class NameLimit(private val full: (Boolean) -> Unit) :
    InputFilter.LengthFilter(LABEL_NAME_MAX) {
    private var stopped = false

    override fun filter(
        source: CharSequence?,
        start: Int,
        end: Int,
        dest: Spanned?,
        dstart: Int,
        dend: Int,
    ): CharSequence? =
        super.filter(source, start, end, dest, dstart, dend).also {
            val stops = it != null
            if (stops != stopped) {
                stopped = stops
                full(stops)
            }
        }
}
