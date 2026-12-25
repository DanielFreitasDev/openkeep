package dev.openkeep.android

import android.os.SystemClock
import android.text.Html
import android.text.SpannableStringBuilder
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal const val TITLE_MAX = 999

/** The most characters an item may hold, as text and with its markup. */
internal const val ITEM_MAX = 1000
private const val ITEM_MARKUP_MAX = 32000

/** The same for the body of a note. */
internal const val BODY_MAX = 19999
internal const val BODY_MARKUP_MAX = 100000

/** Typing goes on as the same step to undo until it rests for this long. */
private const val TYPING_PAUSE = 2000L

private const val STEPS_MAX = 500

/** What a step to undo holds. As in Keep, the title is not part of it. */
private val contentKeys = arrayOf("bodyHtml", "type", "items")

private val complexBody = Regex("<(?:table|ol|ul|hr|pre|blockquote)\\b", RegexOption.IGNORE_CASE)
/** What no text field shows: control characters, and those without a meaning of their own. */
private val unprintable = Regex("[\\u0000-\\u0008\\u000c-\\u001f\\ue000-\\uf8ff]")

private val incompatibleItemMarkup = Regex("<(?:a|code|s|h[3-6])\\b", RegexOption.IGNORE_CASE)

/** Whether this body holds blocks that the editor has no way to show and to write back. */
internal fun String.isComplex() = complexBody.containsMatchIn(this)

internal val JSONObject.isList
    get() = optString("type") == "list"

internal fun JSONObject.entryHtml(): String =
    optString("html").ifEmpty { "<p>${Html.escapeHtml(optString("text"))}</p>" }

/** The body of this list as a text: what is above the items, then each that says something. */
internal fun JSONObject.asText(keepChecked: Boolean = true) =
    optString("bodyHtml") +
        rows("items")
            .filter { (keepChecked || !it.checked) && it.optString("text").isNotEmpty() }
            .sortedBy { it.checked }
            .joinToString("") { it.entryHtml() }

/** Another object with the very same values. */
private fun JSONObject.copy() = JSONObject(this, keys().asSequence().toList().toTypedArray())

private fun JSONObject.write(line: SpannableStringBuilder) =
    write(line.toString(), encodeBody(line))

private fun JSONObject.write(text: String, html: String) {
    put("text", text)
    put("html", if (text.isEmpty()) "" else html)
}

private fun listEntry(line: SpannableStringBuilder = SpannableStringBuilder()) =
    obj("id" to UUID.randomUUID().toString(), "indent" to 0, "checked" to false).apply {
        write(line)
    }

private fun SpannableStringBuilder.lines(): List<SpannableStringBuilder> = buildList {
    val text = this@lines
    var start = 0
    for (end in 0..text.length) {
        if (end < text.length && text[end] != '\n') continue
        add(SpannableStringBuilder(text, start, end))
        start = end + 1
    }
}

/**
 * A place for the caret: a field of the note, and how far into it, or else at its end. The text
 * from there to [end] is selected.
 */
internal data class Caret(val field: String, val at: Int? = null, val end: Int? = at) {
    companion object {
        const val TITLE = "title"
        const val BODY = "body"

        /** Nowhere: the note loses the caret. */
        val NONE = Caret("")
    }
}

/** The note before or after a change, and where the caret was [before] it and [after] it. */
private class Step(val content: JSONObject, val before: Caret?, var after: Caret? = null)

/** The open note as it is written, with all its states before to go back to. */
internal class Draft(initial: JSONObject) {
    /** Every change makes another one, which shares with this one all that stays the same. */
    var current by mutableStateOf(initial)
        private set

    /** Keeps what has become of the note, given what that was before. */
    var save: (JSONObject, JSONObject) -> Unit = { _, _ -> }

    /** Hears of every change right after it. */
    var changed: () -> Unit = {}

    /** Whether the checked items have a section of their own, and where new items go. */
    var apart = true
    var addToBottom = true

    /** Where the caret goes after the latest change, when that did not leave it in its place. */
    var caret: Caret? = null

    /** Tells where the caret is. */
    var here: () -> Caret? = { null }

    /** The same for the steps, which are not about the title. */
    private val spot
        get() = here()?.takeUnless { it.field == Caret.TITLE }

    private val past = ArrayDeque<Step>()
    private val ahead = ArrayDeque<Step>()

    val canUndo
        get() = past.isNotEmpty()

    val canRedo
        get() = ahead.isNotEmpty()

    /** Whether the typing that the latest step goes on with erases text; null when none does. */
    private var erasing: Boolean? = null
    private var typed = 0L

    // A new item has an id of its own until the server gives it another one. Its field keeps the
    // first, and with it the keyboard.
    private val fields = mutableMapOf<String, String>()

    fun field(id: String) = fields[id] ?: id

    private fun JSONObject.content() = JSONObject(this, contentKeys)

    /** Takes the note as it is now after a sync. */
    fun accept(note: JSONObject, resolved: (String) -> String) {
        if (note === current || note.toString() == current.toString()) return
        val before = current.rows("items")
        val after = note.rows("items")
        val ids = after.mapTo(HashSet()) { it.id }
        for (item in before) {
            if (item.id in ids) continue
            val now = resolved(item.id)
            if (now in ids) fields[now] = field(item.id)
        }
        val same =
            listOf("bodyHtml", "type").all { current.optString(it) == note.optString(it) } &&
                before.size == after.size &&
                before.zip(after).all { (old, new) ->
                    field(old.id) == field(new.id) &&
                        old.checked == new.checked &&
                        old.under == new.under &&
                        old.optString("text") == new.optString("text") &&
                        old.entryHtml() == new.entryHtml()
                }
        if (!same) {
            past.clear()
            ahead.clear()
            erasing = null
        }
        current = note
        changed()
    }

    /**
     * Changes the note. Its content is a step to undo; the rest, such as a pin, is not. If nothing
     * changes there is only a step if there is [always] one.
     */
    fun update(
        content: Boolean = true,
        before: Caret? = spot,
        always: Boolean = false,
        block: JSONObject.() -> Unit,
    ) {
        val next = current.copy().apply(block)
        val same = next.toString() == current.toString()
        if (same && !always) return
        if (content) remember(before)
        if (same) changed() else become(next)
        if (content) past.last().after = spot
    }

    /** Keeps the note as it is to go back to. */
    private fun remember(before: Caret?) {
        past.addLast(Step(current.content(), before))
        if (past.size > STEPS_MAX) past.removeFirst()
        ahead.clear()
        erasing = null
    }

    private fun become(next: JSONObject) {
        val before = current
        current = next
        save(next, before)
        changed()
    }

    /**
     * Takes what the [field] holds now: the title, the body or the item with this id. The caret was
     * [before] when it changed.
     */
    fun write(
        field: String,
        text: String,
        html: String,
        edit: Edit,
        before: Caret? = spot,
        now: Long = SystemClock.uptimeMillis(),
    ) {
        if (field == Caret.TITLE) return become(current.copy().put("title", text))
        val erased = edit == Edit.Erased
        if (edit == Edit.Step || erasing != erased || now - typed > TYPING_PAUSE) remember(before)
        else ahead.clear()
        erasing = if (edit == Edit.Step) null else erased
        typed = now
        val next = current.copy()
        when (field) {
            Caret.BODY -> next.put("bodyHtml", html)
            else -> {
                val items =
                    next.rows("items").map {
                        if (it.id == field) it.copy().apply { write(text, html) } else it
                    }
                next.put("items", JSONArray(items))
            }
        }
        become(next)
        past.last().after = spot
    }

    /** Undoes the latest step, or does it once more. The caret goes back with it. */
    fun step(back: Boolean) {
        val step = (if (back) past else ahead).removeLastOrNull() ?: return
        (if (back) ahead else past).addLast(Step(current.content(), step.before, step.after))
        erasing = null
        caret = (if (back) step.before else step.after) ?: Caret.NONE
        become(current.copy().apply { for (key in contentKeys) put(key, step.content.opt(key)) })
    }

    /**
     * Adds [words] at the end of the note: under an empty line, or line by line as items of a list.
     * Answers whether there was room for all of them.
     */
    fun append(words: String): Boolean {
        val lines = words.trim().lines().map { it.replace(unprintable, "") }
        if (current.isList) {
            val wanted = lines.map { it.trim() }.filter { it.isNotEmpty() }
            val room = ITEMS_MAX - current.rows("items").size
            val fitting = wanted.take(room).map { it.take(ITEM_MAX) }
            items {
                for (line in fitting) add(listEntry(SpannableStringBuilder(line)), last = true)
            }
            return fitting == wanted
        }
        val html = current.optString("bodyHtml")
        val body = decodeBody(html)
        val gap = if (body.isBlank()) "" else "\n\n"
        val text = lines.joinToString("\n")
        val fitting = text.take(maxOf(0, BODY_MAX - body.length - gap.length))
        // Each line is a paragraph of its own, and so is the empty one.
        val added = encodeBody(SpannableStringBuilder(gap.drop(1) + fitting))
        val whole = if (gap.isEmpty()) added else html + added
        if (fitting.isEmpty() || whole.length > BODY_MARKUP_MAX) return false
        update { put("bodyHtml", whole) }
        return fitting == text
    }

    /**
     * Turns the text of the note into a list or the list into text. Should there be too much of it,
     * the note stays as it is, and this answers what to say.
     */
    @StringRes
    fun convert(keepChecked: Boolean = true, keepText: Boolean = false): Int? {
        val body = current.optString("bodyHtml")
        if (current.isList) {
            // Writing goes on in a line of its own.
            val whole = current.asText(keepChecked) + "<p></p>"
            if (whole.length > BODY_MARKUP_MAX || decodeBody(whole).length > BODY_MAX)
                return R.string.ed_text_too_long
            caret = Caret(Caret.BODY)
            update {
                put("bodyHtml", whole)
                put("items", JSONArray())
                put("type", "text")
            }
            return null
        }
        // A block or link that only the web app has cannot become an item. The body stays above
        // the list then, just as when both are asked for.
        val mixed = keepText || body.isComplex() || incompatibleItemMarkup.containsMatchIn(body)
        val items = mutableListOf<JSONObject>()
        if (!mixed)
            for (line in decodeBody(body).lines()) {
                if (line.isBlank()) continue
                val item = listEntry(line)
                if (items.size >= ITEMS_MAX) return R.string.ed_too_many_lines
                if (line.length > ITEM_MAX || item.optString("html").length > ITEM_MARKUP_MAX)
                    return R.string.ed_line_too_long
                items += item
            }
        if (items.isEmpty()) items += listEntry()
        caret = Caret(items.last().id)
        update {
            if (!mixed) put("bodyHtml", "")
            put("type", "list")
            put("items", JSONArray(items))
        }
        return null
    }

    private fun items(
        content: Boolean = true,
        before: Caret? = spot,
        always: Boolean = false,
        change: Checklist.() -> Unit,
    ) =
        update(content, before, always) {
            val list = Checklist(rows("items").mapTo(mutableListOf()) { it.copy() }, apart)
            list.change()
            put("items", JSONArray(list.items))
        }

    /** Whether so many more items still fit in the list. */
    fun fits(more: Int = 1) = current.rows("items").size + more <= ITEMS_MAX

    fun check(id: String, on: Boolean) = items { check(id, on) }

    fun move(id: String, next: String?) = items { move(id, next) }

    /** As in the reference, moving the first item up is a step to undo although nothing moves. */
    fun step(id: String, down: Boolean) = items(always = !down) { step(id, down) }

    fun indent(id: String, under: Boolean) = items { if (under) indent(id) else outdent(id) }

    fun remove(id: String) = items { caret = remove(id)?.let { Caret(field(it)) } }

    fun uncheckAll() = items { for (item in items) item.checked = false }

    fun removeChecked() = items { items.removeAll { it.checked } }

    /** Gives a new list its first item, which nobody takes back. */
    fun begin() =
        items(content = false) {
            val item = listEntry()
            add(item, last = true)
            caret = Caret(item.id)
        }

    /** Adds an empty item for the row that asks for one. Fails when the list is full. */
    fun add(): Boolean {
        if (!fits()) return false
        items {
            val item = listEntry()
            add(item, addToBottom)
            caret = Caret(item.id)
        }
        return true
    }

    /** Ends an item at [from] and begins a new one with what follows [to]. */
    fun split(id: String, from: Int, to: Int): Boolean {
        if (!fits()) return false
        items {
            val item = items.find { it.id == id } ?: return@items
            val line = decodeBody(item.entryHtml())
            val rest = SpannableStringBuilder(line, minOf(to, line.length), line.length)
            line.delete(minOf(from, line.length), line.length)
            item.write(line)
            val added = listEntry(rest)
            insert(added, id)
            caret = Caret(added.id, 0)
        }
        return true
    }

    /**
     * Gives an item the first line of [text], and each other line an item of its own after it. The
     * caret is at [at] in the text, and was [before] when that was pasted.
     */
    fun spread(id: String, text: SpannableStringBuilder, at: Int, before: Caret? = spot): Boolean {
        val lines = text.lines()
        if (!fits(lines.size - 1) || lines.any { it.length > ITEM_MAX }) return false
        items(before = before) {
            val item = items.find { it.id == id } ?: return@items
            item.write(lines.first())
            var last = item.id
            var rest = at - lines.first().length - 1
            if (rest < 0) caret = Caret(field(id), at)
            for (line in lines.drop(1)) {
                val added = listEntry(line)
                insert(added, last)
                last = added.id
                if (rest in 0..line.length) caret = Caret(last, rest)
                rest -= line.length + 1
            }
        }
        return true
    }

    /** Joins an item to the one above it. */
    fun join(id: String) = items {
        val text = items.find { it.id == id }?.let { decodeBody(it.entryHtml()) } ?: return@items
        val before = items.toList()
        val above = join(id) ?: return@items
        val line = decodeBody(above.entryHtml())
        val at = line.length
        if (at + text.length > ITEM_MAX) {
            items.clear()
            items += before
            return@items
        }
        above.write(line.append(text))
        caret = Caret(field(above.id), at)
    }

    /** Has the checked item [chosen] take the place of the one being typed, unchecked. */
    fun suggest(id: String, chosen: String) = items {
        val item = items.find { it.id == id } ?: return@items
        val other = items.find { it.id == chosen } ?: return@items
        item.write(decodeBody(other.entryHtml()).append(' '))
        remove(chosen)
        caret = Caret(field(id))
    }
}
