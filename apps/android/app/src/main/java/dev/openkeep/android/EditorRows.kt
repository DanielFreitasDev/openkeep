package dev.openkeep.android

import android.text.Html
import android.text.SpannableString
import android.text.TextDirectionHeuristics
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.annotation.LayoutRes
import androidx.core.view.ContentInfoCompat
import androidx.core.view.ViewCompat
import androidx.core.view.isVisible
import androidx.core.view.marginEnd
import androidx.core.view.marginStart
import androidx.core.view.updateLayoutParams
import com.google.android.flexbox.FlexboxLayout
import org.json.JSONObject

/** A row with one of the texts of the note. */
internal interface TextRow {
    /** The name that the draft and [Caret] have for the text. */
    val field: String

    /** What "Find in note" looks through, if it does. */
    val content: String?
        get() = null

    fun text(view: View): TextView
}

/** Lays an open note out in rows, and moves its items about as their grips are dragged. */
internal class EditorRows(private val screen: EditorView) : NoteList.Mover {
    /** The item that a finger holds, and how many of the others come before its place. */
    private class Lifted(val field: String, var after: Int? = null)

    private val draft = screen.draft
    private var lifted: Lifted? = null

    /** The items that stay while one is lifted, and the row of the first of them. */
    private var others = emptyList<JSONObject>()
    private var first = 0

    /** Whether the markup of the text shows in place of the text itself. */
    private var source = false

    fun rows(): List<RowList.Row> = buildList {
        val note = draft.current
        val page = screen.page
        if (note.hasFired()) add(FiredRow())
        val media = note.rows("attachments")
        val images = media.filter { it.isPicture }
        if (images.isNotEmpty()) add(ImagesRow(screen, images))
        add(TitleRow())
        val body = note.optString("bodyHtml")
        when {
            source || body.isComplex() -> add(SourceRow())
            !note.isList || note.hasText() || screen.writes(Caret.BODY) -> add(BodyRow())
        }
        if (note.isList) addItems(note)
        add(SpaceRow())
        val kinds = media.groupBy { it.optString("kind") }
        kinds["audio"]?.let { add(VoiceRow(screen, it)) }
        kinds["file"]?.let { add(FilesRow(screen, it)) }
        val details = NoteDetails(note, page.labels, page.user, page.time)
        if (!details.isEmpty()) add(DetailsRow(details))
        if (page.links.isNotEmpty()) add(LinksRow(screen, page.links))
    }

    private fun MutableList<RowList.Row>.addItems(note: JSONObject) {
        val all = note.rows("items")
        val list = Checklist(all.toMutableList(), draft.apart)
        val place = if (draft.apart) Place.Open else Place.All
        val listed = if (draft.apart) all.filterNot { it.checked } else all
        val adds = screen.editable && draft.fits()
        if (adds && !draft.addToBottom) add(AddRow())
        val index = listed.indexOfFirst { draft.field(it.id) == lifted?.field }
        if (index < 0) {
            lifted = null
            listed.mapTo(this) { ItemRow(screen, it, place, list) }
        } else {
            // What lies under the item goes along, out of sight.
            val gone = list.whole(listed[index].id)
            others = listed - gone.toSet()
            first = size
            val wanted = lifted!!.run { after ?: index.also { after = it } }
            val after = wanted.coerceAtMost(others.size)
            others.mapTo(this) { ItemRow(screen, it, place, list) }
            add(first + after, ItemRow(screen, listed[index], place, list, gap = true))
        }
        if (adds && draft.addToBottom) add(AddRow())
        val checked = if (draft.apart) list.checked() else emptyList()
        if (checked.isEmpty()) return
        add(CheckedRow(all.size - listed.size))
        if (screen.page.folded) return
        checked.mapTo(this) { (item) -> ItemRow(screen, item, Place.Checked, list) }
    }

    override fun lift(row: RowList.Row): View? {
        if (row !is ItemRow || !row.grips) return null
        val copy = row.create(screen.list) as ItemView
        lifted = Lifted(row.field)
        screen.render()
        return copy.float(row, screen.color)
    }

    override val places
        get() = first..first + others.size

    override var gap: Int
        get() = first + (lifted?.after ?: 0)
        set(value) {
            lifted?.after = value - first
            screen.render()
        }

    override fun drop() {
        val moved = lifted ?: return
        lifted = null
        val item = draft.current.rows("items").find { draft.field(it.id) == moved.field }
        if (item != null) draft.move(item.id, others.getOrNull(moved.after ?: 0)?.id)
        screen.render()
    }

    /** A row of a layout of its own, of which a note has one at most. */
    private abstract inner class Single(key: String, @param:LayoutRes private val layout: Int) :
        RowList.Row(key) {
        override fun create(parent: ViewGroup): View =
            LayoutInflater.from(parent.context).inflate(layout, parent, false)
    }

    /** What the title and the text have in common as fields. */
    private open inner class Writing(private val field: EditorField, private val id: String) :
        EditorField.Listener {
        override fun written(text: String, html: String, edit: Edit, before: Caret?) =
            draft.write(id, text, html, edit, before)

        override fun focused(on: Boolean) = screen.focused(field, on)

        override fun styled() = screen.styled(field)

        override fun undo() = draft.step(back = true)

        override fun linked(text: String, url: String) = screen.linked(text, url)

        override fun pictured(content: ContentInfoCompat) = screen.paste(content)
    }

    private fun EditorField.opens() {
        isFocusable = screen.editable
        isFocusableInTouchMode = screen.editable
    }

    /** Stands over a note whose reminder went off and is not done yet. */
    private inner class FiredRow : Single("fired", R.layout.editor_fired) {
        override fun bind(view: View) {
            val due = Due(view.context, draft.current.reminder()!!)
            view.findViewById<TextView>(R.id.editor_fired_text).text = due.text
            view.findViewById<View>(R.id.editor_fired_done).setOnClickListener {
                screen.events.finish()
            }
        }
    }

    private inner class TitleRow : Single(Caret.TITLE, R.layout.editor_title), TextRow {
        override val field = Caret.TITLE

        override fun text(view: View): TextView = view.findViewById(R.id.editor_title)

        override fun create(parent: ViewGroup) =
            super.create(parent).also { view ->
                view.findViewById<EditorField>(R.id.editor_title).run {
                    keepType(24f, display = true, contextual = false)
                    rich = false
                    next = true
                    most = TITLE_MAX
                }
            }

        override fun bind(view: View) {
            view.findViewById<EditorField>(R.id.editor_title).run {
                listener =
                    object : Writing(this, Caret.TITLE) {
                        override fun focused(on: Boolean) {
                            super.focused(on)
                            offerToClear(view)
                        }

                        override fun entered(from: Int, to: Int): Boolean {
                            screen.enter()
                            return true
                        }

                        override fun full() = screen.say(R.string.ed_title_full)
                    }
                opens()
                show(Caret.TITLE, draft.current.optString("title"))
            }
            offerToClear(view)
            view.findViewById<View>(R.id.editor_list_menu).run {
                isVisible = draft.current.isList && screen.editable
                setOnClickListener(screen::showListMenu)
            }
        }

        /** While the title is being written, there is a button to clear it on the side it ends. */
        private fun offerToClear(view: View) {
            val title = view.findViewById<View>(R.id.editor_title)
            val button = view.findViewById<View>(R.id.editor_title_clear)
            val words = draft.current.optString("title")
            val mirrored = title.layoutDirection == View.LAYOUT_DIRECTION_RTL
            val usual =
                if (mirrored) TextDirectionHeuristics.FIRSTSTRONG_RTL
                else TextDirectionHeuristics.FIRSTSTRONG_LTR
            val ahead = usual.isRtl(words, 0, words.length) == mirrored
            button.isVisible = title.hasFocus() && screen.editable && words.isNotEmpty()
            button.backgroundTintList = screen.bars.above
            button.setOnClickListener { draft.write(Caret.TITLE, "", "", Edit.Step) }
            val before = if (button.isVisible && !ahead) view.context.pixels(42f) else 0
            val after = if (button.isVisible && ahead) view.context.pixels(56f) else 0
            if (title.marginStart == before && title.marginEnd == after) return
            title.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                marginStart = before
                marginEnd = after
            }
            button.updateLayoutParams<FrameLayout.LayoutParams> {
                gravity = Gravity.BOTTOM or if (ahead) Gravity.END else Gravity.START
            }
        }

        override fun clear(view: View) = view.findViewById<EditorField>(R.id.editor_title).clear()
    }

    private inner class BodyRow : Single(Caret.BODY, R.layout.editor_body), TextRow {
        override val field = Caret.BODY

        override val content
            get() = decodeBody(draft.current.optString("bodyHtml")).toString()

        override fun text(view: View) = view as TextView

        override fun create(parent: ViewGroup) =
            super.create(parent).also {
                (it as EditorField).run {
                    keepType(16f, contextual = false)
                    bullets = true
                    most = BODY_MAX
                }
            }

        override fun bind(view: View) {
            (view as EditorField).run {
                listener =
                    object : Writing(this, Caret.BODY) {
                        override fun full() = screen.say(R.string.ed_note_full)
                    }
                helper = screen.suggestions
                opens()
                labels = screen.tags
                hint = if (draft.current.isList) null else context.getString(R.string.ed_note)
                show(Caret.BODY, draft.current.optString("bodyHtml"))
                find(screen.find.words, screen.find.at(Caret.BODY))
            }
        }

        override fun clear(view: View) = (view as EditorField).clear()
    }

    /**
     * A text with parts that only the web app can write, such as a table. It is not made flat by an
     * edit of something else, and can be edited here by its markup.
     */
    private inner class SourceRow : Single("source", R.layout.editor_source), TextRow {
        private val body = draft.current.optString("bodyHtml")

        override val field = Caret.BODY

        override val content =
            if (source) body else Html.fromHtml(body, Html.FROM_HTML_MODE_COMPACT).toString().trim()

        override fun text(view: View): TextView =
            view.findViewById(if (source) R.id.editor_source else R.id.editor_source_text)

        override fun create(parent: ViewGroup) =
            super.create(parent).also { view ->
                view.findViewById<EditorField>(R.id.editor_source).run {
                    rich = false
                    most = BODY_MARKUP_MAX
                }
            }

        override fun bind(view: View) {
            val at = screen.find.at(Caret.BODY)
            view.findViewById<TextView>(R.id.editor_source_text).run {
                isVisible = !source
                text = SpannableString(content).apply { mark(screen.find.words, at) }
            }
            view.findViewById<EditorField>(R.id.editor_source).run {
                isVisible = source
                listener = Writing(this, Caret.BODY)
                opens()
                show(Caret.BODY, body)
                find(screen.find.words, at)
            }
            view.findViewById<View>(R.id.editor_source_edit).run {
                isVisible = screen.editable
                setOnClickListener {
                    source = !source
                    screen.render()
                }
            }
        }

        override fun clear(view: View) = view.findViewById<EditorField>(R.id.editor_source).clear()
    }

    private inner class AddRow : Single("add", R.layout.editor_add_item) {
        override fun bind(view: View) =
            view.setOnClickListener { if (!draft.add()) screen.say(R.string.ed_list_full) }
    }

    /** Heads the checked items and folds them away. */
    private inner class CheckedRow(private val count: Int) :
        Single("checked", R.layout.editor_checked) {
        override fun bind(view: View) {
            val context = view.context
            val folded = screen.page.folded
            view
                .findViewById<ImageView>(R.id.editor_checked_arrow)
                .setImageResource(if (folded) R.drawable.editor_fold else R.drawable.editor_expand)
            view.findViewById<TextView>(R.id.editor_checked_text).text =
                context.resources.getQuantityString(R.plurals.ed_checked_count, count, count)
            view.findViewById<View>(R.id.editor_checked).run {
                contentDescription =
                    context.getString(if (folded) R.string.ed_unfold else R.string.ed_fold)
                ViewCompat.setStateDescription(
                    this,
                    context.getString(if (folded) R.string.ed_folded else R.string.ed_unfolded),
                )
                setOnClickListener { screen.events.fold(!folded) }
            }
        }
    }

    /** Keeps the last line off the edge, and off what follows it. */
    private class SpaceRow : RowList.Row("space") {
        override fun create(parent: ViewGroup) =
            View(parent.context).apply { minimumHeight = context.pixels(16f) }

        override fun bind(view: View) = Unit
    }

    private inner class DetailsRow(private val details: NoteDetails) :
        Single("details", R.layout.editor_details) {
        override fun bind(view: View) =
            details.show(view as FlexboxLayout, screen.look) {
                if (screen.available) screen.events.turn(it)
            }
    }
}
