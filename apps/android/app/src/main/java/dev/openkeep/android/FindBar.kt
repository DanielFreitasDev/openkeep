package dev.openkeep.android

import android.graphics.Color
import android.os.Bundle
import android.text.Spannable
import android.text.Spanned
import android.text.TextPaint
import android.text.style.CharacterStyle
import android.text.style.UpdateAppearance
import android.view.KeyEvent
import android.view.View
import android.view.ViewTreeObserver
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import androidx.annotation.ColorInt
import androidx.annotation.IdRes
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.graphics.Insets
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.button.MaterialButton

/** What Keep marks the words with that somebody looks for, and the place among them at hand. */
private const val FOUND = 0xfffdd663.toInt()
private const val AT_HAND = 0xfffbbc04.toInt()

private val quotes = Regex("""['"]|[^'"]+""")

/** Sets off a part of a text that somebody looks for, on a dark note the same as on a light one. */
private class Found(@param:ColorInt private val color: Int) : CharacterStyle(), UpdateAppearance {
    override fun updateDrawState(paint: TextPaint) {
        paint.color = Color.BLACK
        paint.bgColor = color
    }
}

/** What to look for in a text to find [words], whose quotes may be curved ones there. */
internal fun sought(words: String): Regex {
    val pattern =
        quotes.findAll(words.replace("…", "...")).joinToString("") {
            when (it.value) {
                "'" -> "['‘’‛‚]"
                "\"" -> "[\"“”‟„⹂]"
                else -> Regex.escape(it.value)
            }
        }
    return Regex(pattern, RegexOption.IGNORE_CASE)
}

/** Marks every place that has [words], and the one with the number [at] more than the others. */
internal fun Spannable.mark(words: Regex?, at: Int = -1) {
    for (mark in getSpans(0, length, Found::class.java)) removeSpan(mark)
    words?.findAll(this)?.forEachIndexed { index, place ->
        val color = if (index == at) AT_HAND else FOUND
        val end = place.range.last + 1
        setSpan(Found(color), place.range.first, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
}

/** A place that has the words somebody looks for: which one of those in the text of a [field]. */
internal data class Spot(val field: String, val index: Int)

/** All places in [texts] that have the words. Each text comes with the name of its field. */
internal fun Regex.spots(texts: List<Pair<String, String>>): List<Spot> =
    texts.flatMap { (field, text) -> List(findAll(text).count()) { Spot(field, it) } }

/** The place that [old] is by now: the same one, or else the last one before it in its text. */
internal fun List<Spot>.closest(old: Spot?): Spot? =
    lastOrNull { it.field == old?.field && it.index <= old.index } ?: firstOrNull()

/**
 * "Find in note": the bar that takes the place of the one at the bottom, and goes through all that
 * the note has of the words in it.
 */
internal class FindBar(private val screen: EditorView) {
    private val look = screen.look
    private val tools: View = screen.root.findViewById(R.id.editor_tools)
    private val bar: View = screen.root.findViewById(R.id.editor_find)
    private val margin = bar.paddingBottom
    private val field: EditText = bar.findViewById(R.id.editor_find_text)
    private val up = step(R.id.editor_find_up, by = -1)
    private val down = step(R.id.editor_find_down, by = 1)

    /** What the texts of the note mark, if anything. */
    var words: Regex? = null
        private set

    /** The texts as they were last searched, the places in them, and the one of those at hand. */
    private var texts = emptyList<Pair<String, String>>()
    private var spots = emptyList<Spot>()
    var spot: Spot? = null
        private set

    /** Whether the place at hand has yet to come into sight. */
    private var due = false

    private var shown by mutableStateOf(false)

    /** Whether the bar is there. */
    var open
        get() = shown
        private set(value) {
            shown = value
            bar.isVisible = value
            tools.isVisible = !value
        }

    init {
        bar.findViewById<View>(R.id.editor_find_close).setOnClickListener { close() }
        field.doAfterTextChanged {
            words = if (it.isNullOrEmpty()) null else sought(it.toString())
            spot = null
            due = true
            screen.render()
        }
        field.setOnKeyListener { _, code, event ->
            val back = event.hasModifiers(KeyEvent.META_SHIFT_ON)
            val steps =
                (code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER) &&
                    (back || event.hasNoModifiers())
            if (steps && event.action == KeyEvent.ACTION_DOWN) go(if (back) -1 else 1)
            steps
        }
        field.setOnEditorActionListener { _, action, _ ->
            (action == EditorInfo.IME_ACTION_SEARCH).also { if (it) search() }
        }
    }

    private fun step(@IdRes id: Int, by: Int) =
        bar.findViewById<MaterialButton>(id).apply { setOnClickListener { go(by) } }

    /** Keeps the bar clear of what lies over the edges of the window. */
    fun inset(edges: Insets) =
        bar.updatePadding(left = edges.left, right = edges.right, bottom = margin + edges.bottom)

    fun open() {
        open = true
        type()
    }

    private fun type() {
        field.requestFocus()
        // The keyboard only comes to a window with the focus, which after a sheet takes a moment.
        field.viewTreeObserver.addOnWindowFocusChangeListener(
            object : ViewTreeObserver.OnWindowFocusChangeListener {
                override fun onWindowFocusChanged(focused: Boolean) {
                    field.viewTreeObserver.removeOnWindowFocusChangeListener(this)
                    if (open) Typing.start(field)
                }
            }
        )
    }

    fun close() {
        Typing.stop(field)
        if (field.isInTouchMode) field.clearFocus() else screen.root.requestFocus()
        field.setText("")
        open = false
    }

    /** The key for a search on the keyboard, which only has to go away: the places show already. */
    private fun search() {
        if (field.length() > 0)
            field.announceForAccessibility(look.getString(R.string.find_searching, field.text))
        Typing.stop(field)
    }

    /** Which of the places in the text of this field is at hand, or -1. */
    fun at(name: String) = spot?.takeIf { it.field == name }?.index ?: -1

    /** Looks through the note as it is now. The place at hand stays the same if it can. */
    fun look(rows: List<RowList.Row>) {
        val now =
            if (words == null) emptyList()
            else rows.mapNotNull { row -> (row as? TextRow)?.run { content?.let { field to it } } }
        if (now != texts) due = true
        texts = now
        spots = words?.spots(now).orEmpty()
        spot = spots.closest(spot)
        up.offer(R.string.ed_find_up)
        down.offer(R.string.ed_find_down)
    }

    private fun MaterialButton.offer(@StringRes name: Int) {
        val place = spots.indexOf(spot) + 1
        isEnabled = place > 0
        icon = icon.apply { alpha = if (isEnabled) 255 else FAINT }
        contentDescription = look.getString(name)
        if (place > 0) {
            val status = look.getString(R.string.ed_find_place, place, spots.size)
            contentDescription = "$status. $contentDescription"
        }
    }

    /** Goes to the next place or to the one before, from the last one to the first. */
    private fun go(by: Int) {
        if (spots.isEmpty()) return
        spot = spots[(spots.indexOf(spot) + by).mod(spots.size)]
        due = true
        screen.render()
    }

    /** Has the list go to the place at hand, unless it already did and the user has moved on. */
    fun show() {
        val spot = spot ?: return
        if (due) screen.reveal(spot, words ?: return)
        due = false
    }

    /** What to keep for the same note in another window. */
    fun save() =
        Bundle().apply {
            if (!open) return@apply
            putString(WORDS, field.text.toString())
            putInt(PLACE, spots.indexOf(spot))
            putBoolean(FOCUS, field.hasFocus())
        }

    fun restore(saved: Bundle?) {
        val text = saved?.getString(WORDS) ?: return
        open = true
        field.setText(text)
        field.setSelection(text.length)
        spot = spots.getOrNull(saved.getInt(PLACE))
        due = true
        screen.render()
        if (saved.getBoolean(FOCUS)) type()
    }

    private companion object {
        /** How much of the arrows shows, out of 255, when there is nowhere to go. */
        const val FAINT = 97
        const val WORDS = "words"
        const val PLACE = "place"
        const val FOCUS = "focus"
    }
}
