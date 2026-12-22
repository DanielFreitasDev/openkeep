package dev.openkeep.android

import android.content.Context
import android.graphics.Typeface
import android.text.*
import android.text.style.MetricAffectingSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import kotlin.math.roundToInt
import org.jsoup.Jsoup
import org.jsoup.nodes.Element
import org.jsoup.nodes.Node
import org.jsoup.nodes.TextNode

// Keep a single marker for each mark so toggling bold does not erase a heading.
private class Mark(val tag: String) : MetricAffectingSpan() {
    override fun updateMeasureState(p: TextPaint) {
        when {
            tag == "strong" -> p.isFakeBoldText = true
            tag == "em" -> p.textSkewX = -0.25f
            tag == "u" -> p.isUnderlineText = true
            tag == "s" -> p.isStrikeThruText = true
            tag == "code" -> p.typeface = Typeface.MONOSPACE
            tag.startsWith("a ") -> {
                p.isUnderlineText = true
                p.color = p.linkColor
            }
            tag.startsWith("h") -> {
                p.isFakeBoldText = true
                p.textSize *= if (tag == "h1") 1.5f else 1.25f
            }
        }
    }

    override fun updateDrawState(tp: TextPaint) = updateMeasureState(tp)
}

private val headings = (1..6).map { "h$it" }

internal fun decodeBody(html: String): SpannableStringBuilder {
    val out = SpannableStringBuilder()
    fun read(node: Node) {
        if (node is TextNode) {
            out.append(node.wholeText)
            return
        }
        if (node !is Element) return
        val name = node.normalName()
        if (name == "br") {
            out.append('\n')
            return
        }
        val tag = if (name == "a") "a href=\"${escape(node.attr("href"))}\"" else name
        val start = out.length
        node.childNodes().forEach(::read)
        if (name != "p" && out.length > start) {
            out.setSpan(Mark(tag), start, out.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
    }
    Jsoup.parseBodyFragment(html).body().childNodes().forEachIndexed { i, node ->
        if (i > 0 && node is Element && (node.tagName() == "p" || node.tagName() in headings))
            out.append('\n')
        read(node)
    }
    return out
}

private fun escape(s: String) =
    s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")

// Encode adjacent runs with a common stack prefix. Crossing marks must close
// and reopen at the boundary to remain valid when TipTap parses them again.
internal fun encodeBody(text: Editable) = buildString {
    var start = 0
    val raw = text.toString()
    while (start <= raw.length) {
        val end = raw.indexOf('\n', start).takeIf { it >= 0 } ?: raw.length
        val block =
            text.getSpans(start, end, Mark::class.java).firstOrNull { it.tag in headings }?.tag
                ?: "p"
        append("<$block>")
        var active = emptyList<String>()
        fun switch(next: List<String>) {
            val prefix = active.zip(next).takeWhile { it.first == it.second }.size
            active.drop(prefix).asReversed().forEach { append("</${it.substringBefore(' ')}>") }
            next.drop(prefix).forEach { append("<$it>") }
            active = next
        }
        var pos = start
        while (pos < end) {
            val next = text.nextSpanTransition(pos, end, Mark::class.java)
            switch(
                text
                    .getSpans(pos, next, Mark::class.java)
                    .map { it.tag }
                    .filterNot { it in headings }
                    .distinct()
                    .sorted()
            )
            append(escape(raw.substring(pos, next)))
            pos = next
        }
        switch(emptyList())
        append("</$block>")
        start = end + 1
    }
}

// The activity uses a platform theme, not AppCompat's, so the editor stays a platform EditText;
// AppCompat only arrived as a dependency of the Material Components sheet.
@android.annotation.SuppressLint("AppCompatCustomView")
internal class EditorField(context: Context, val rich: Boolean) : EditText(context) {
    var activeStyles by mutableStateOf(emptySet<String>())
        private set

    override fun onSelectionChanged(start: Int, end: Int) {
        super.onSelectionChanged(start, end)
        // EditText may call this before Kotlin initializes its fields.
        if (isAttachedToWindow && !changing) readStyles()
    }

    fun readStyles() {
        if (!rich || selectionStart < 0 || selectionEnd < 0) return
        val from = minOf(selectionStart, selectionEnd)
        val to = maxOf(selectionStart, selectionEnd)
        activeStyles =
            text
                .getSpans(from, to, Mark::class.java)
                .filter { text.getSpanStart(it) <= from && text.getSpanEnd(it) >= to }
                .map { it.tag.substringBefore(' ') }
                .toSet()
    }

    var latest: String? = null
    var changing = false
    var commit: (String, String) -> Unit = { _, _ -> }

    fun publish() {
        if (changing) return
        val plain = text.toString()
        val value = if (rich) encodeBody(text) else plain
        if (latest == value) return
        latest = value
        commit(value, plain)
    }

    fun toggle(tag: String) {
        if (!rich || !isEnabled) return
        val a = minOf(selectionStart, selectionEnd).coerceAtLeast(0)
        val b = maxOf(selectionStart, selectionEnd).coerceAtLeast(0)
        val block = tag in headings || tag == "p"
        val start = if (block) text.substring(0, a).lastIndexOf('\n') + 1 else a
        val end = if (block) text.indexOf('\n', b).takeIf { it >= 0 } ?: length() else b
        fun add(value: String, from: Int, to: Int) {
            text.setSpan(
                Mark(value),
                from,
                to,
                if (from == to) Spanned.SPAN_INCLUSIVE_INCLUSIVE
                else Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
            )
        }
        var remove = false
        for (mark in text.getSpans(start, end, Mark::class.java)) {
            if (
                tag.isNotEmpty() &&
                    mark.tag != tag &&
                    !(block && mark.tag in headings) &&
                    !(tag.startsWith("a ") && mark.tag.startsWith("a "))
            )
                continue
            val low = text.getSpanStart(mark)
            val high = text.getSpanEnd(mark)
            if (low <= start && high >= end && mark.tag == tag) remove = true
            text.removeSpan(mark)
            if (low < start)
                text.setSpan(Mark(mark.tag), low, start, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            if (high > end) add(mark.tag, end, high)
        }
        if (!remove && tag.isNotEmpty() && tag != "p") add(tag, start, end)
        readStyles()
        publish()
    }
}

@Composable
internal fun EditField(
    value: String,
    hintId: Int,
    enabled: Boolean,
    modifier: Modifier,
    rich: Boolean,
    focus: Boolean = false,
    checked: Boolean = false,
    active: (EditorField) -> Unit,
    released: (EditorField) -> Unit,
    next: ((IntRange) -> Unit)? = null,
    changed: (String, String) -> Unit,
) {
    val title = hintId == R.string.ed_title
    val item = hintId == R.string.ed_item
    val ink = LocalContentColor.current
    val prompt = stringResource(hintId)
    val onFocus by rememberUpdatedState(active)
    val onBlur by rememberUpdatedState(released)
    val onNext by rememberUpdatedState(next)
    AndroidView(
        modifier = modifier,
        factory = { context ->
            EditorField(context, rich).apply {
                background = null
                gravity =
                    if (title || item) Gravity.CENTER_VERTICAL or Gravity.START
                    else Gravity.TOP or Gravity.START
                val horizontal = if (item) (6 * resources.displayMetrics.density).toInt() else 0
                val vertical = if (title) 0 else (2 * resources.displayMetrics.density).toInt()
                setPadding(0, vertical, horizontal, vertical)
                inputType =
                    InputType.TYPE_CLASS_TEXT or
                        InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or
                        InputType.TYPE_TEXT_FLAG_AUTO_CORRECT or
                        InputType.TYPE_TEXT_FLAG_MULTI_LINE
                // Whole pixels, like the sizes Views read from a theme.
                val size = if (title) 24f else 16f
                val pixels = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, resources.displayMetrics)
                setTextSize(TypedValue.COMPLEX_UNIT_PX, pixels.roundToInt().toFloat())
                val provided =
                    KeepFonts.typefaces[if (title) "Google Sans/400" else "Google Sans Text/400"]
                if (provided != null) typeface = provided
                else {
                    typeface = resources.getFont(R.font.google_sans)
                    fontVariationSettings =
                        if (title) "'opsz' 18, 'wght' 400" else "'opsz' 17, 'wght' 400"
                }
                letterSpacing = 0f
                fontFeatureSettings = "calt off"
                if (item) setLineSpacing(0f, 1.1f)
                imeOptions =
                    (if (title || item) EditorInfo.IME_ACTION_NEXT
                    else EditorInfo.IME_ACTION_NONE) or EditorInfo.IME_FLAG_NO_EXTRACT_UI
                if (item) {
                    fun split() {
                        onNext?.invoke(
                            minOf(selectionStart, selectionEnd)..maxOf(selectionStart, selectionEnd)
                        )
                    }
                    setOnEditorActionListener { _, action, _ ->
                        if (
                            action == EditorInfo.IME_ACTION_NEXT ||
                                action == EditorInfo.IME_ACTION_DONE
                        ) {
                            split()
                            true
                        } else false
                    }
                    setOnKeyListener { _, key, event ->
                        if (key != KeyEvent.KEYCODE_ENTER && key != KeyEvent.KEYCODE_NUMPAD_ENTER)
                            false
                        else {
                            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0)
                                split()
                            true
                        }
                    }
                }
                setOnFocusChangeListener { _, hasFocus ->
                    if (hasFocus) {
                        readStyles()
                        onFocus(this)
                    } else onBlur(this)
                }
                addTextChangedListener(
                    object : TextWatcher {
                        override fun beforeTextChanged(
                            s: CharSequence?,
                            start: Int,
                            count: Int,
                            after: Int,
                        ) = Unit

                        override fun onTextChanged(
                            s: CharSequence?,
                            start: Int,
                            before: Int,
                            count: Int,
                        ) = Unit

                        override fun afterTextChanged(s: Editable?) = publish()
                    }
                )
                if (focus && enabled)
                    post {
                        if (requestFocus()) {
                            if (item) setSelection(0)
                            context
                                .getSystemService(
                                    android.view.inputmethod.InputMethodManager::class.java
                                )
                                .showSoftInput(this, 0)
                        }
                    }
            }
        },
        onRelease = released,
        update = { field ->
            field.commit = changed
            field.hint = prompt
            field.isEnabled = enabled
            field.paint.isStrikeThruText = checked
            field.setTextColor(ink.copy(alpha = if (checked) .38f else 1f).toArgb())
            field.setHintTextColor(ink.copy(alpha = .65f).toArgb())
            field.setLinkTextColor(ink.toArgb())
            if (field.latest != value) {
                val pos = field.selectionStart
                field.changing = true
                field.latest = value
                field.filters = emptyArray()
                field.setText(if (rich) decodeBody(value) else value)
                field.setSelection(
                    if (pos < 0) field.length() else pos.coerceAtMost(field.length())
                )
                field.changing = false
                field.readStyles()
                field.filters =
                    arrayOf(
                        InputFilter.LengthFilter(
                            when {
                                title -> 999
                                item -> 1000
                                rich -> 19999
                                else -> 100000
                            }
                        )
                    )
            }
        },
    )
}
