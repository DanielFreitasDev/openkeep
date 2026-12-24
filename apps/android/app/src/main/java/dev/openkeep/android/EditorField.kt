package dev.openkeep.android

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Paint
import android.graphics.Rect
import android.os.Bundle
import android.text.Editable
import android.text.InputFilter
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextWatcher
import android.text.style.ForegroundColorSpan
import android.util.AttributeSet
import android.view.DragEvent
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.view.inputmethod.InputMethodManager
import android.view.inputmethod.TextAttribute
import android.widget.TextView
import androidx.annotation.RequiresApi
import androidx.appcompat.widget.AppCompatEditText
import androidx.core.view.ContentInfoCompat

/** What a change to a field was. Each of the last kind is a step of its own to undo. */
internal enum class Edit {
    Typed,
    Erased,
    Step,
}

// What the lines of a list begin with: room, a sign or a number, more room and the first letter.
private val bullet = Regex("""^(\s*)([-+*•＊])([ \t\u200F]+)(\S?)""")
private val number = Regex("""^(\s*)([1-9][0-9]{0,3})([).][ \t\u200F]+)(\S?)""")
private val star = Regex("""^\s*\* $""")

/** Where the names of the commands come from by which Google's keyboard tells of dictation. */
private const val DICTATION = "com.google.android.apps.inputmethod"

/** As much of a text as the finger shows while it drags it. */
private const val DRAGGED_MAX = 20

/** The label a text names with "#". */
private class Tag(color: Int) : ForegroundColorSpan(color)

/**
 * A text of the open note. It tells [listener] about every change at once, in the markup of notes
 * where it is [rich].
 */
internal class EditorField(context: Context, attrs: AttributeSet? = null) :
    AppCompatEditText(context, attrs) {
    interface Listener {
        /** The caret was [before] when the text changed. */
        fun written(text: String, html: String, edit: Edit, before: Caret?)

        fun focused(on: Boolean) {}

        /** What is typed next has other marks now, or something is selected or no longer so. */
        fun styled() {}

        /** Enter was pressed over this part of the text. Answers whether that did something. */
        fun entered(from: Int, to: Int) = false

        /** Backspace was pressed at the very start. */
        fun erasedBefore() = false

        /** An arrow key leaves the text at its start, or at its end if [forward]. */
        fun left(forward: Boolean) = false

        fun undo() {}

        /** The text is as long as it may get. */
        fun full() {}

        /** Somebody pasted these pictures, or chose them on the keyboard. */
        fun pictured(content: ContentInfoCompat) {}

        fun linked(text: String, url: String) {}

        /** Whether a screen reader can delete what the text belongs to. */
        val deletes
            get() = false

        fun delete() {}
    }

    /** What offers completions for the text while it is typed. */
    interface Helper {
        /** [count] characters at [start] took the place of [before] others. */
        fun typed(field: EditorField, start: Int, before: Int, count: Int, shrunk: Boolean)

        fun close(field: EditorField)
    }

    var listener: Listener? = null
    var helper: Helper? = null
    var rich = true

    /** Whether lists that begin with a sign or a number go on by themselves. */
    var bullets = false

    /** Whether the keyboard offers to move on rather than a new line. */
    var next = false

    /** Whether it is the text of a checked item, which is faint and struck out. */
    var checked = false
        set(value) {
            if (field == value) return
            field = value
            val line = Paint.STRIKE_THRU_TEXT_FLAG
            paintFlags = if (value) paintFlags or line else paintFlags and line.inv()
            refreshDrawableState()
        }

    /** The most characters it takes. */
    var most = 0
        set(value) {
            if (field == value) return
            field = value
            filters = arrayOf(Limit(value))
        }

    /** The names of the labels of the note, which show where the text has them after a "#". */
    var labels = emptyList<String>()
        set(value) {
            if (field == value) return
            field = value
            highlight()
        }

    /** What somebody looks for in the note, and which of its places in this text is at hand. */
    private var sought: Regex? = null
    private var at = -1

    /** The names of the marks that what is typed next will have. */
    var styles = emptySet<String>()
        private set

    /** Whether part of the text is selected. */
    var selects = false
        private set

    /** Whether the text is being dictated, when suggestions would only be in the way. */
    var dictated = false
        private set

    /** Whether the caret may be out of sight, which lasts only until the field is used. */
    var isQuiet = false

    /** Those chosen at the caret before any text has them. */
    private var chosen: Set<String>? = null

    /** The part of the note that it shows, and what that was when last told or shown. */
    private var owner: String? = null
    private var latest: String? = null

    /** Whether the change under way comes from the app rather than from the keyboard. */
    private var changing = false

    /** Where the caret is right after the field has gone on with a list, to take that back. */
    private var continued = -1

    /** Whether the keyboard has just shortened the word it is still at work on. */
    private var shrunk = false

    /** Whether the change under way is one step to undo, whatever comes before it and after. */
    private var whole = false

    /** Whether the finger is on the selected text. */
    private var grasped = false

    /** The part of the text that is being dragged, while the caret goes along with the finger. */
    private var dragged: IntRange? = null

    // The constructor of the class above calls some of the methods below.
    private var ready = false

    init {
        addTextChangedListener(Watch())
        receivePictures { listener?.pictured(it) }
        setOnEditorActionListener { _, action, _ ->
            action == EditorInfo.IME_ACTION_NEXT && listener?.entered(low, high) == true
        }
        ready = true
    }

    private val low
        get() = minOf(selectionStart, selectionEnd).coerceAtLeast(0)

    private val high
        get() = maxOf(selectionStart, selectionEnd).coerceAtLeast(0)

    /** What is selected, as a place in the note. */
    val caret
        get() = owner?.let { Caret(it, low, high) }

    /**
     * Shows [html], the text of [of], unless the field has just told it. While that stays the same
     * only what differs changes: the caret and the keyboard keep their place in it.
     */
    fun show(of: String, html: String) {
        if (of == owner && html == latest) return
        val content = if (rich) decodeBody(html) else SpannableStringBuilder(html)
        val text = text
        change {
            // Links show in what is set as a whole, as in Keep.
            if (of != owner || text == null) setText(content) else text.become(content)
        }
        letGo()
        owner = of
        latest = html
        chosen = null
        continued = -1
        highlight()
        readStyles()
    }

    private fun Editable.become(next: SpannableStringBuilder) {
        val most = minOf(length, next.length)
        var head = 0
        while (head < most && this[head] == next[head]) head++
        var tail = 0
        while (tail < most - head && this[length - 1 - tail] == next[next.length - 1 - tail]) tail++
        if (head + tail < maxOf(length, next.length))
            replace(head, length - tail, next.substring(head, next.length - tail))
        for (mark in getSpans(0, length, Mark::class.java)) removeSpan(mark)
        for (mark in next.getSpans(0, next.length, Mark::class.java)) setSpan(
            mark,
            next.getSpanStart(mark),
            next.getSpanEnd(mark),
            next.getSpanFlags(mark),
        )
    }

    /** Has the keyboard give up the word it was at work on: the app has changed the text. */
    private fun letGo() {
        val content = text ?: return
        if (BaseInputConnection.getComposingSpanStart(content) < 0) return
        BaseInputConnection.removeComposingSpans(content)
        context.getSystemService(InputMethodManager::class.java).restartInput(this)
    }

    /** Forgets the text, for the view to show another one. */
    fun clear() {
        listener = null
        helper?.close(this)
        helper = null
        owner = null
        latest = null
    }

    private inline fun change(block: () -> Unit) {
        changing = true
        block()
        changing = false
    }

    private fun publish(edit: Edit, before: Caret? = caret) {
        val content = text ?: return
        val html = if (rich) encodeBody(content) else content.toString()
        if (html == latest) return
        latest = html
        listener?.written(content.toString(), html, edit, before)
    }

    private inner class Watch : TextWatcher {
        private var from = 0
        private var count = 0
        private var old = SpannableStringBuilder()
        private var marks = emptySet<String>()
        private var place: Caret? = null

        override fun beforeTextChanged(text: CharSequence, start: Int, count: Int, after: Int) {
            if (changing) return
            from = start
            old = SpannableStringBuilder(text, start, start + count)
            marks = chosen ?: marksAt(text as Spanned, if (count > 0) start + count else start)
            place = caret
        }

        override fun onTextChanged(text: CharSequence, start: Int, before: Int, count: Int) {
            this.count = count
        }

        override fun afterTextChanged(text: Editable) {
            if (changing) return
            val most = minOf(old.length, count)
            var head = 0
            while (head < most && old[head] == text[from + head]) head++
            var tail = 0
            while (
                tail < most - head && old[old.length - 1 - tail] == text[from + count - 1 - tail]
            ) tail++
            if (rich) restyle(text, head, tail)
            continued = -1
            val from = from
            val before = old.length
            val count = count
            val typed = text.substring(from + head, from + count - tail)
            publish(
                if (whole || '\n' in typed) Edit.Step
                else if (typed.isEmpty() && before > count) Edit.Erased else Edit.Typed,
                place,
            )
            highlight()
            if (bullets && typed.length == 1 && tail == 0) goOn(text, from + count)
            helper?.typed(this@EditorField, from, before, count, shrunk)
        }

        /** What is still the same keeps its marks. What is new gets those of its place. */
        private fun restyle(text: Editable, head: Int, tail: Int) {
            text.cut(from, from + count) { it.name !in headings }
            val shift = from + count - old.length
            for (mark in old.getSpans(0, old.length, Mark::class.java)) {
                if (mark.name in headings) continue
                val start = old.getSpanStart(mark)
                val end = old.getSpanEnd(mark)
                text.put(mark.tag, from + start, from + minOf(end, head))
                text.put(mark.tag, shift + maxOf(start, old.length - tail), shift + end)
            }
            for (tag in marks) text.put(tag, from + head, from + count - tail)
            var start = text.lineStart(from)
            while (start <= from + count) {
                val end = text.lineEnd(start)
                val heading =
                    text.getSpans(start, end, Mark::class.java).firstOrNull {
                        it.name in headings &&
                            text.getSpanStart(it) <= start &&
                            (text.getSpanEnd(it) > start || start == end)
                    }
                text.head(start, end, heading?.tag)
                start = end + 1
            }
        }
    }

    /**
     * Continues a list after a new line, or ends it where its latest line is empty, and draws the
     * bullet of one that begins with a star.
     */
    private fun goOn(text: Editable, at: Int) {
        val start = text.lineStart(at - 1)
        val place = caret
        if (text[at - 1] == ' ') {
            if (!star.matches(text.substring(start, at))) return
            change { text.replace(at - 2, at - 1, "•") }
        } else if (text[at - 1] == '\n') {
            val line = text.substring(start, at - 1)
            val numbered = number.find(line)
            val found = numbered ?: bullet.find(line) ?: return
            val (_, indent, sign, room, first) = found.groupValues
            change {
                if (first.isEmpty()) text.delete(start, at)
                else if (numbered == null) text.insert(at, "$indent$sign$room")
                else {
                    text.insert(at, "$indent${sign.toInt() + 1}$room")
                    count(text, text.lineEnd(at) + 1, sign.toInt() + 2)
                }
            }
        } else return
        publish(Edit.Step, place)
        continued = selectionStart
    }

    /** Numbers the lines from [start] on that go on with a list. */
    private fun count(text: Editable, start: Int, first: Int) {
        var line = start
        var next = first
        while (line < text.length) {
            val found = number.find(text.substring(line, text.lineEnd(line))) ?: return
            val (_, indent, old) = found.groupValues
            val from = line + indent.length
            text.replace(from, from + old.length, "${next++}")
            line = text.lineEnd(line) + 1
        }
    }

    private fun takeBack(): Boolean {
        if (continued < 0 || low != continued || high != continued) return false
        continued = -1
        listener?.undo()
        return true
    }

    private fun enter() = takeBack() || listener?.entered(low, high) == true

    private fun erase() = takeBack() || high == 0 && listener?.erasedBefore() == true

    private inner class Keys(keyboard: InputConnection) : InputConnectionWrapper(keyboard, true) {
        private inline fun commit(text: CharSequence, write: (CharSequence) -> Boolean): Boolean {
            // Several lines at once are pasted, not typed.
            if (text.indexOf('\n') != text.length - 1 || text.isEmpty()) return write(text)
            beginBatchEdit()
            if (text.length > 1) write(text.dropLast(1)) else finishComposingText()
            if (!enter()) write("\n")
            endBatchEdit()
            return true
        }

        override fun commitText(text: CharSequence, at: Int) =
            commit(text) { super.commitText(it, at) }

        @RequiresApi(33)
        override fun commitText(text: CharSequence, at: Int, attribute: TextAttribute?) =
            commit(text) { super.commitText(it, at, attribute) }

        private inline fun compose(text: CharSequence, write: () -> Boolean): Boolean {
            val content = this@EditorField.text ?: return write()
            val word =
                BaseInputConnection.getComposingSpanEnd(content) -
                    BaseInputConnection.getComposingSpanStart(content)
            shrunk = text.length < word
            return write().also { shrunk = false }
        }

        override fun setComposingText(text: CharSequence, at: Int) =
            compose(text) { super.setComposingText(text, at) }

        @RequiresApi(33)
        override fun setComposingText(text: CharSequence, at: Int, attribute: TextAttribute?) =
            compose(text) { super.setComposingText(text, at, attribute) }

        override fun deleteSurroundingText(before: Int, after: Int) =
            before == 1 && after == 0 && low == high && erase() ||
                super.deleteSurroundingText(before, after)
    }

    override fun onCreateInputConnection(info: EditorInfo): InputConnection? {
        val keyboard = super.onCreateInputConnection(info) ?: return null
        if (next) {
            val own = EditorInfo.IME_MASK_ACTION or EditorInfo.IME_FLAG_NO_ENTER_ACTION
            info.imeOptions = info.imeOptions and own.inv() or EditorInfo.IME_ACTION_NEXT
        }
        // This also brings the keyboard back after a dialog, or once the screen has been turned.
        if (hasFocus()) Typing.start(this)
        return Keys(keyboard)
    }

    override fun onPrivateIMECommand(action: String?, data: Bundle?): Boolean {
        when (action) {
            "$DICTATION.DICTATION_ACTIVE" -> dictated = true
            "$DICTATION.DICTATION_INACTIVE" -> dictated = false
        }
        return action != null
    }

    override fun onKeyDown(code: Int, event: KeyEvent): Boolean {
        return when (code) {
            KeyEvent.KEYCODE_ENTER,
            KeyEvent.KEYCODE_NUMPAD_ENTER ->
                // The keyboard's own key for the next field comes here too.
                !event.isCtrlPressed && !next && enter()
            KeyEvent.KEYCODE_DEL -> erase()
            KeyEvent.KEYCODE_DPAD_UP,
            KeyEvent.KEYCODE_DPAD_LEFT ->
                event.hasNoModifiers() && high == 0 && listener?.left(forward = false) == true
            KeyEvent.KEYCODE_DPAD_DOWN,
            KeyEvent.KEYCODE_DPAD_RIGHT ->
                event.hasNoModifiers() && low == length() && listener?.left(forward = true) == true
            else -> false
        } || super.onKeyDown(code, event)
    }

    /** The selected text, with its looks for the apps that know what to do with them. */
    private fun selected(): ClipData {
        val part = SpannableStringBuilder(text, low, high)
        val kinds = arrayOf(ClipDescription.MIMETYPE_TEXT_HTML, ClipDescription.MIMETYPE_TEXT_PLAIN)
        return ClipData(null, kinds, ClipData.Item(part.toString(), encodeBody(part)))
    }

    /** Takes [part] out of the text, along with a space that nothing needs any more. */
    private fun takeOut(part: IntRange) {
        val content = text ?: return
        setSelection(part.first, part.last + 1)
        val out = content.around(part)
        whole = true
        content.delete(out.first, out.last + 1)
        whole = false
    }

    override fun onTextContextMenuItem(id: Int): Boolean {
        val cuts = id == android.R.id.cut
        if (!cuts && id != android.R.id.copy || low == high) return super.onTextContextMenuItem(id)
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(selected())
        if (cuts) takeOut(low until high) else setSelection(high)
        return true
    }

    override fun performLongClick(): Boolean {
        if (!grasped) return super.performLongClick()
        val shadow = View.inflate(context, R.layout.dragged_text, null) as TextView
        shadow.text = text?.substring(low, high)?.take(DRAGGED_MAX)
        shadow.setTextColor(textColors)
        shadow.measure(0, 0)
        shadow.layout(0, 0, shadow.measuredWidth, shadow.measuredHeight)
        val part = low until high
        if (startDragAndDrop(selected(), DragShadowBuilder(shadow), this, DRAG_FLAG_GLOBAL))
            dragged = part
        return true
    }

    override fun onDragEvent(event: DragEvent): Boolean {
        when (event.action) {
            DragEvent.ACTION_DRAG_STARTED -> {
                // Pictures are for the note as a whole, and what comes from it stays in its field.
                val picture = event.clipDescription?.hasMimeType("image/*") == true
                if (picture || event.localState != null && !isFocused) return false
            }
            DragEvent.ACTION_DROP -> {
                val part = dragged
                if (part != null) {
                    // Let go where it was, it stays there.
                    if (getOffsetForPosition(event.x, event.y) in part) return true
                    takeOut(part)
                }
            }
            DragEvent.ACTION_DRAG_ENDED -> dragged = null
        }
        return super.onDragEvent(event)
    }

    override fun onFocusChanged(focused: Boolean, direction: Int, previous: Rect?) {
        super.onFocusChanged(focused, direction, previous)
        if (!ready) return
        chosen = null
        readStyles()
        if (!focused) {
            dictated = false
            helper?.close(this)
        }
        listener?.focused(focused)
    }

    override fun onWindowFocusChanged(focused: Boolean) {
        super.onWindowFocusChanged(focused)
        if (!focused) helper?.close(this)
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        helper?.close(this)
    }

    override fun bringPointIntoView(offset: Int) = !isQuiet && super.bringPointIntoView(offset)

    override fun onSelectionChanged(start: Int, end: Int) {
        super.onSelectionChanged(start, end)
        isQuiet = false
        if (!ready || changing) return
        readStyles()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        isQuiet = false
        val before = low to high
        grasped = low < high && getOffsetForPosition(event.x, event.y) in low..high
        val taken = super.onTouchEvent(event)
        if (before != low to high) chosen = null
        if (event.actionMasked == MotionEvent.ACTION_UP) {
            helper?.close(this)
            if (low == high) touchLink()
        }
        return taken
    }

    private fun touchLink() {
        val content = text ?: return
        fun follow(link: Any, url: String): Boolean {
            val start = content.getSpanStart(link)
            val end = content.getSpanEnd(link)
            if (low <= start || low >= end) return false
            listener?.linked(content.substring(start, end), url)
            return true
        }
        if (urls.any { follow(it, it.url) }) return
        content.getSpans(low, low, Mark::class.java).any { it.url != null && follow(it, it.url!!) }
    }

    private fun readStyles() {
        val content = text ?: return
        val start = content.lineStart(low)
        val heading =
            content.getSpans(start, content.lineEnd(start), Mark::class.java).firstOrNull {
                it.name in headings
            }
        val inline =
            if (low == high) chosen ?: marksAt(content, low)
            else
                content
                    .getSpans(low, high, Mark::class.java)
                    .filter { content.getSpanStart(it) <= low && content.getSpanEnd(it) >= high }
                    .map { it.tag }
                    .toSet()
        val now = inline.map { it.substringBefore(' ') }.toSet() + setOfNotNull(heading?.name)
        if (now == styles && selects == (low != high)) return
        styles = now
        selects = low != high
        listener?.styled()
    }

    /** The marks of what is typed at [at]: those of the character before it on the line. */
    private fun marksAt(text: Spanned, at: Int): Set<String> {
        if (at <= 0 || text[at - 1] == '\n') return emptySet()
        return text
            .getSpans(at - 1, at, Mark::class.java)
            .filter { it.name !in headings && it.name != "a" }
            .map { it.tag }
            .toSet()
    }

    /** Sets or takes away a mark, "p" for no heading, or nothing for no marks at all. */
    fun toggle(name: String) {
        val content = text ?: return
        if (!rich || !isEnabled) return
        if (name in headings || name == "p") {
            val heading = name.takeIf { it != "p" }
            var start = content.lineStart(low)
            val last = high
            while (start <= last) {
                val end = content.lineEnd(start)
                content.head(start, end, heading)
                start = end + 1
            }
        } else if (low == high) {
            val now = chosen ?: marksAt(content, low)
            chosen = if (name.isEmpty()) emptySet() else if (name in now) now - name else now + name
        } else if (name.isEmpty()) content.cut(low, high) { it.name !in headings }
        else if (name in styles) content.cut(low, high) { it.name == name }
        else content.put(name, low, high)
        readStyles()
        publish(Edit.Step)
    }

    /** Makes the selected text a link. */
    fun link(url: String) {
        val content = text ?: return
        if (low == high) return
        content.cut(low, high) { it.name == "a" }
        content.put(linkTag(url), low, high)
        readStyles()
        publish(Edit.Step)
    }

    /** Puts [words] in the place of a part of the text, as one step to undo. */
    fun complete(from: Int, to: Int, words: String) {
        val content = text ?: return
        val before = caret
        change { content.replace(from, to, words) }
        letGo()
        setSelection(from + words.length)
        publish(Edit.Step, before)
        highlight()
    }

    /** Marks where the text has these words, and the place with the number [at] in another way. */
    fun find(words: Regex?, at: Int) {
        if (words == sought && at == this.at) return
        sought = words
        this.at = at
        highlight()
    }

    /** Sets off what the text has of the labels of the note, and of what somebody looks for. */
    private fun highlight() {
        val content = text ?: return
        for (tag in content.getSpans(0, content.length, Tag::class.java)) content.removeSpan(tag)
        showTags(content)
        content.mark(sought, at)
    }

    private fun showTags(content: Editable) {
        if (labels.isEmpty() || '#' !in content) return
        val color = context.themeColor(R.attr.editorTag)
        for (label in labels) {
            val name = "#$label"
            var at = content.indexOf(name, ignoreCase = true)
            while (at >= 0) {
                val end = at + name.length
                content.setSpan(Tag(color), at, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                at = content.indexOf(name, end + 1, ignoreCase = true)
            }
        }
    }

    override fun onCreateDrawableState(space: Int): IntArray {
        if (!checked) return super.onCreateDrawableState(space)
        val state = super.onCreateDrawableState(space + 1)
        return mergeDrawableStates(state, intArrayOf(android.R.attr.state_checked))
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        if (listener?.deletes == true)
            info.addAction(
                AccessibilityAction(R.id.editor_delete, context.getString(R.string.delete))
            )
    }

    override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
        if (action != R.id.editor_delete) return super.performAccessibilityAction(action, arguments)
        listener?.delete()
        return true
    }

    private inner class Limit(most: Int) : InputFilter.LengthFilter(most) {
        override fun filter(
            source: CharSequence?,
            start: Int,
            end: Int,
            dest: Spanned?,
            dstart: Int,
            dend: Int,
        ): CharSequence? {
            // What a note already holds is shown whole, however long.
            if (changing) return null
            return super.filter(source, start, end, dest, dstart, dend).also {
                if (it != null) listener?.full()
            }
        }
    }
}

private const val PUNCTUATION = "!@#$%^&*()+=\\|{}[];:\"/?.,<>~`“”¿¡"

/**
 * What goes from this text with the words at [part]: also the space after them, or the one before
 * them when punctuation or another space follows. So Google's editors do it.
 */
internal fun CharSequence.around(part: IntRange): IntRange {
    val last = this[part.last]
    if (this[part.first].isWhitespace() || last.isWhitespace()) return part
    val before = getOrNull(part.first - 1)
    val after = getOrNull(part.last + 1)
    if (before != null && !before.isWhitespace()) return part
    if (after == ' ') return part.first..part.last + 1
    if (before != ' ' || after == null || after == '\n') return part
    val ends = after.isWhitespace() || after in PUNCTUATION && last !in PUNCTUATION
    return if (ends) part.first - 1..part.last else part
}

private fun CharSequence.lineStart(at: Int) = if (at == 0) 0 else lastIndexOf('\n', at - 1) + 1

private fun CharSequence.lineEnd(at: Int) = indexOf('\n', at).let { if (it < 0) length else it }

/** Takes the marks that [which] names off a part of a text. */
private fun Editable.cut(from: Int, to: Int, which: (Mark) -> Boolean) {
    if (from >= to) return
    for (mark in getSpans(from, to, Mark::class.java)) {
        if (!which(mark)) continue
        val start = getSpanStart(mark)
        val end = getSpanEnd(mark)
        removeSpan(mark)
        put(mark.tag, start, minOf(end, from))
        put(mark.tag, maxOf(start, to), end)
    }
}

/** Marks a part of a text, as one with the same mark next to it. */
private fun Editable.put(tag: String, from: Int, to: Int) {
    if (from >= to) return
    var start = from
    var end = to
    val around = getSpans(maxOf(from - 1, 0), minOf(to + 1, length), Mark::class.java)
    for (mark in around) {
        if (mark.tag != tag || getSpanEnd(mark) < from || getSpanStart(mark) > to) continue
        start = minOf(start, getSpanStart(mark))
        end = maxOf(end, getSpanEnd(mark))
        removeSpan(mark)
    }
    setSpan(Mark(tag), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
}

/** Makes a whole line this heading, or none. */
private fun Editable.head(from: Int, to: Int, tag: String?) {
    for (mark in getSpans(from, to, Mark::class.java)) {
        if (mark.name !in headings) continue
        val start = getSpanStart(mark)
        val end = getSpanEnd(mark)
        removeSpan(mark)
        if (start < from) setSpan(Mark(mark.tag), start, from - 1, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
        if (end > to) setSpan(Mark(mark.tag), to + 1, end, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    }
    if (tag != null) setSpan(Mark(tag), from, to, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
}
