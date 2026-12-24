package dev.openkeep.android

import android.text.SpannableString
import android.text.Spanned
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.ImageView
import android.widget.PopupWindow
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.appcompat.R.attr.listPopupWindowStyle
import androidx.appcompat.widget.ListPopupWindow
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.view.ViewCompat
import androidx.core.view.updateLayoutParams
import org.json.JSONArray
import org.json.JSONObject

/** An item is only compared with the checked ones from this many characters on. */
private const val ITEM_LEAST = 2
private const val ITEMS_OFFERED = 2

/**
 * The list that hangs from the text while it is typed: it has the labels that a word after a "#"
 * may become, or the checked items that begin as the item at hand does.
 */
internal class Suggestions(private val screen: EditorView) : EditorField.Helper {
    private enum class Kind {
        Labels,
        Items,
    }

    private class Offer(
        val text: CharSequence,
        @param:DrawableRes val icon: Int? = null,
        val spoken: String? = null,
        val faint: Boolean = false,
        val pick: () -> Unit,
    )

    private val look = screen.look
    private val anchor: View = screen.root.findViewById(R.id.editor_anchor)
    private val rows = Rows()
    private val wide = look.pixels(224f)
    private val popup =
        ListPopupWindow(look, null, listPopupWindowStyle).apply {
            setAdapter(rows)
            width = wide
            height = ListPopupWindow.WRAP_CONTENT
            inputMethodMode = PopupWindow.INPUT_METHOD_NEEDED
            anchorView = anchor
            setOnDismissListener { close() }
        }

    /** The field being completed, and where in it the "#" is or the item begins. */
    private var field: EditorField? = null
    private var kind = Kind.Labels
    private var at = 0

    var open by mutableStateOf(false)
        private set

    override fun typed(field: EditorField, start: Int, before: Int, count: Int, shrunk: Boolean) {
        val text = field.text ?: return
        val end = start + count
        if (!field.hasFocus() || field.dictated || end > text.length) return close()
        if (this.field !== field) {
            if (text.getOrNull(end - 1) == '#') begin(field, Kind.Labels, end - 1)
            else if (screen.list.rows.rowOf(field) is ItemRow) begin(field, Kind.Items, 0)
            else return
        } else {
            val last = if (count > 0) text[end - 1] else null
            val goesOn =
                when (kind) {
                    Kind.Labels -> end > at && text[at] == '#' && last?.isWhitespace() != true
                    Kind.Items -> before <= count && last != '\n'
                }
            if (!goesOn || shrunk) return close()
        }
        rows.offers =
            when (kind) {
                Kind.Labels -> labels(text.substring(at + 1, end))
                Kind.Items -> items(text.toString())
            }
        if (rows.isEmpty) {
            // Without a label there is nothing to offer for the "#" alone, but for what follows it.
            if (kind == Kind.Items || popup.isShowing) close()
            return
        }
        show()
        rows.notifyDataSetChanged()
    }

    override fun close(field: EditorField) {
        if (field === this.field) close()
    }

    private fun begin(field: EditorField, kind: Kind, at: Int) {
        this.field = field
        this.kind = kind
        this.at = at
    }

    fun close() {
        field = null
        open = false
        popup.dismiss()
    }

    /** Hangs the list from the line that the word is on. */
    private fun show() {
        val field = field ?: return
        val layout = field.layout ?: return
        val line = layout.getLineForOffset(at)
        val (left, top) = IntArray(2).also(field::getLocationInWindow)
        val (rootLeft, rootTop) = IntArray(2).also(screen.root::getLocationInWindow)
        anchor.x = (left - rootLeft).toFloat()
        anchor.y = (top - rootTop + field.totalPaddingTop + layout.getLineTop(line)).toFloat()
        val tall = layout.getLineBottom(line) - layout.getLineTop(line)
        anchor.updateLayoutParams { height = tall }
        // The list is placed at once, but Compose lays the line it is to hang from out later.
        anchor.layout(anchor.left, anchor.top, anchor.right, anchor.top + tall)
        popup.horizontalOffset =
            minOf(
                layout.getPrimaryHorizontal(at).toInt() + field.paddingStart,
                screen.root.width - wide,
            )
        popup.show()
        open = true
        popup.listView?.run {
            overScrollMode = View.OVER_SCROLL_ALWAYS
            ViewCompat.setAccessibilityPaneTitle(this, look.getString(R.string.ed_suggestions))
        }
    }

    private fun labels(query: String): List<Offer> = buildList {
        val labels = screen.page.labels
        if (query.isNotEmpty() && labels.none { it.name.equals(query, ignoreCase = true) }) {
            val text = SpannableString(look.getString(R.string.ed_suggest_label, query))
            val start = text.length - query.length
            text.setSpan(Mark("strong"), start, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            val full = labels.size >= LABELS_MAX
            val faint = full || labels.objection(query) != null
            add(Offer(text, R.drawable.editor_plus, faint = faint) { create(query, full) })
        }
        labels
            .filter { it.name.contains(query, ignoreCase = true) }
            .mapTo(this) { Offer(it.name) { complete(it, query) } }
    }

    private fun create(name: String, full: Boolean) {
        val objection = if (full) R.string.label_limit else screen.page.labels.objection(name)
        if (objection == null) return complete(screen.events.createLabel(name), name)
        close()
        if (!full) return screen.say(objection)
        screen.say(look.getString(objection), look.getString(R.string.label_view)) {
            Typing.stop(screen.root)
            screen.events.turn("editLabels")
        }
    }

    /** Writes the name of the label where only [query] is so far, and puts it on the note. */
    private fun complete(label: JSONObject, query: String) {
        val field = field ?: return
        val at = at
        close()
        field.complete(at, at + 1 + query.length, "#${label.name} ")
        screen.draft.update(content = false) { put("labelIds", JSONArray(ids() + label.id)) }
    }

    private fun items(text: String): List<Offer> {
        val row = field?.let(screen.list.rows::rowOf) as? ItemRow
        if (row == null || text.length < ITEM_LEAST) return emptyList()
        return screen.draft.current
            .rows("items")
            .filter { it.checked && it.id != row.id && it.optString("text").startsWith(text, true) }
            .take(ITEMS_OFFERED)
            .map { item ->
                val name = item.optString("text")
                val spoken = look.getString(R.string.ed_suggest_item, name)
                Offer(name, R.drawable.editor_boxes, spoken) {
                    close()
                    screen.draft.suggest(row.id, item.id)
                }
            }
    }

    private inner class Rows : BaseAdapter() {
        var offers = emptyList<Offer>()

        override fun getCount() = offers.size

        override fun getItem(position: Int) = offers[position]

        override fun getItemId(position: Int) = position.toLong()

        override fun getViewTypeCount() = 2

        override fun getItemViewType(position: Int) = if (offers[position].icon == null) 0 else 1

        override fun getView(position: Int, old: View?, parent: ViewGroup): View {
            val offer = offers[position]
            val layout =
                if (offer.icon == null) R.layout.editor_label else R.layout.editor_suggestion
            val view = old ?: LayoutInflater.from(look).inflate(layout, parent, false)
            view.contentDescription = offer.spoken
            view.setOnClickListener { offer.pick() }
            view.findViewById<TextView>(R.id.editor_suggestion_text).run {
                text = offer.text
                alpha = if (offer.faint) FAINT else 1f
            }
            if (offer.icon != null)
                view
                    .findViewById<ImageView>(R.id.editor_suggestion_icon)
                    .setImageResource(offer.icon)
            return view
        }
    }

    private companion object {
        const val FAINT = .38f
    }
}
