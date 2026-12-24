package dev.openkeep.android

import android.annotation.SuppressLint
import android.graphics.Rect
import android.graphics.drawable.Drawable
import android.view.GestureDetector
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup.MarginLayoutParams
import android.widget.ImageView
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.annotation.StringRes
import androidx.appcompat.R.attr.popupMenuStyle
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.widget.PopupMenu
import androidx.coordinatorlayout.widget.CoordinatorLayout
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.Insets
import androidx.core.view.ContentInfoCompat
import androidx.core.view.ViewCompat
import androidx.core.view.doOnAttach
import androidx.core.view.doOnLayout
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import com.google.android.material.R.attr.colorOnSurfaceVariant
import com.google.android.material.R.attr.colorSurface
import java.time.Instant
import org.json.JSONObject

/** What an open note shows beyond what its draft holds. */
internal data class EditorPage(
    /** The note before an action that is being announced: its buttons only change after that. */
    val before: JSONObject? = null,
    val labels: List<JSONObject> = emptyList(),
    val user: String = "",
    /** Whether the note can be shared with others. */
    val shares: Boolean = false,
    /** How many seconds each recording takes. */
    val lengths: Map<String, Int> = emptyMap(),
    /** The picture whose words are on their way. */
    val reading: String? = null,
    val links: List<LinkCard> = emptyList(),
    /** Whether the checked items are out of sight. */
    val folded: Boolean = false,
    /** When the reminder last came to look another way. */
    val time: Instant = Instant.EPOCH,
)

/** What an open note asks of the app around it. */
internal interface EditorEvents {
    fun close()

    /** Goes to the board, also if there has been none so far. */
    fun up()

    /** Opens a sheet or a screen of the app for the note. */
    fun turn(page: String)

    /** Does what a snackbar announces, such as putting the note in the archive. */
    fun mutate(change: String)

    /** Puts boxes in front of the lines, or takes them away. */
    fun toggleList()

    fun fold(on: Boolean)

    /** The reminder that went off is done with. */
    fun finish()

    fun createLabel(name: String): JSONObject
}

/**
 * The screen of an open note, made of the views that Keep's is made of: the rows of the note
 * between the app bar and the bar at the bottom.
 */
@SuppressLint("ClickableViewAccessibility")
internal class EditorView(
    val look: BoardContext,
    val draft: Draft,
    val media: EditorMedia,
    val links: LinkCards,
    private val notices: Notices,
    val events: EditorEvents,
) {
    @SuppressLint("InflateParams")
    val root = LayoutInflater.from(look).inflate(R.layout.editor, null) as CoordinatorLayout
    val list: NoteList = root.findViewById(R.id.editor_list)
    private val art: ImageView = root.findViewById(R.id.editor_art)
    private val shield: View = root.findViewById(R.id.editor_shield)
    private val host: CoordinatorLayout = root.findViewById(R.id.editor_notices)
    private val top: View = root.findViewById(R.id.editor_bar)
    private val bottom: View = root.findViewById(R.id.editor_tools)
    private val side = look.pixels(16f)
    private val barHeight = look.pixels(72f)
    private val around = look.pixels(16f)

    var page = EditorPage()
        private set

    /** Whether the caret belongs in the body of the note, where nobody has put it yet. */
    var rests = false

    /** Whether all cards for links show rather than the first few. */
    var allLinks = false

    val bars = EditorBars(this)
    val find = FindBar(this)
    val suggestions = Suggestions(this)
    private val layout = EditorRows(this)
    private var rows = emptyList<RowList.Row>()
    private var edges = Insets.NONE
    private var dialog: AlertDialog? = null

    /** The note as its buttons show it. */
    private val note
        get() = page.before ?: draft.current

    /** Whether the note is not in the trash. */
    val available
        get() = note.isNull("trashedAt")

    /** Whether its content can be changed. */
    val editable
        get() =
            available &&
                !draft.current.optBoolean("locked") &&
                draft.current.optString("role") != "viewer"

    /** Whether the note has a drawing in the background. */
    val drawn
        get() = draft.current.optString("background") in ArtDrawable

    private val tint
        get() = noteTint(draft.current, look.dark)

    @get:ColorInt
    val color
        get() = tint ?: look.themeColor(colorSurface)

    /** Whether the note has neither a color nor a drawing. */
    val plain
        get() = tint == null

    /** The names of its labels, which stand out in the text after a "#". */
    val tags
        get(): List<String> {
            val ids = draft.current.ids()
            return page.labels.filter { it.id in ids }.map { it.name }
        }

    /** The field that has the caret. */
    val field
        get() = list.findFocus() as? EditorField

    init {
        list.mover = layout
        list.rows.onMove = bars::scrolled
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            inset(insets.edges)
            insets
        }
        // The library's bar would make room for the bars of the system once more.
        ViewCompat.setOnApplyWindowInsetsListener(bottom) { _, insets -> insets }
        root.doOnAttach {
            ViewCompat.getRootWindowInsets(it)?.let { insets -> inset(insets.edges) }
            notices.inEditor(host)
        }
        root.addOnLayoutChangeListener { _, _, from, _, to, _, before, _, after ->
            if (to - from != after - before) root.post(::fit)
        }
        shield.setOnTouchListener { _, event ->
            if (event.actionMasked == MotionEvent.ACTION_DOWN) refuse()
            false
        }
        val taps =
            GestureDetector(
                look,
                object : GestureDetector.SimpleOnGestureListener() {
                    override fun onSingleTapUp(event: MotionEvent): Boolean {
                        write()
                        return false
                    }
                },
            )
        root.receiveDrops({ editable }) { content ->
            if (content == null) say(R.string.ed_drop_failed) else paste(content)
        }
        list.rows.setOnTouchListener { rows, event ->
            if (editable && event.y > (rows as RowList).end) taps.onTouchEvent(event)
            false
        }
    }

    /** Adds the pictures that somebody pasted or let go here to the note. */
    fun paste(content: ContentInfoCompat) = media.paste(content, draft.current.room())

    /** Keeps the note clear of what lies over the edges of the window. */
    private fun inset(next: Insets) {
        if (next == edges) return
        edges = next
        top.updatePadding(left = next.left, top = next.top, right = next.right)
        bottom.updatePadding(
            left = side + next.left,
            right = side + next.right,
            bottom = next.bottom,
        )
        find.inset(next)
        fit()
    }

    /** Has the bar at the bottom go where the keyboard leaves too little room for it. */
    private fun fit() {
        val height = root.height.takeIf { it > 0 } ?: look.resources.displayMetrics.heightPixels
        val room = height - edges.bottom
        val leaves = room <= 0 || barHeight.toFloat() / room > BAR_MOST
        bottom.translationY =
            if (leaves) maxOf(bottom.measuredHeight, barHeight + edges.bottom).toFloat() else 0f
        list.updateLayoutParams<MarginLayoutParams> {
            leftMargin = edges.left
            rightMargin = edges.right
            bottomMargin = edges.bottom + if (leaves) 0 else barHeight
        }
    }

    fun show(next: EditorPage) {
        if (next == page && rows.isNotEmpty()) return
        page = next
        render()
    }

    /** Shows the note as the draft has it now. */
    fun render() {
        rows = layout.rows()
        find.look(rows)
        list.rows.held = find.spot?.let { rowOf(it.field)?.key }
        list.rows.show(rows)
        root.setBackgroundColor(color)
        showArt()
        shield.isVisible = !editable
        bars.show()
        place()
        find.show()
    }

    private fun showArt() {
        val name = draft.current.optString("background")
        if (art.tag == name) return
        art.tag = name
        val ink = ColorUtils.setAlphaComponent(look.themeColor(colorOnSurfaceVariant), 64)
        val drawing: Drawable? =
            if (drawn) ArtDrawable(name, ink, art.layoutParams.width, gap = 0) else null
        art.setImageDrawable(drawing)
    }

    /**
     * The row with the text of this name. An item that heads checked ones is there twice, and the
     * first time is the one to write in.
     */
    private fun rowOf(name: String) = rows.find { it is TextRow && it.field == name }

    /** Where the text of this name shows. An item can also be out of sight, folded away. */
    private fun textOf(name: String): TextView? {
        val row = rowOf(name) ?: return null
        return list.rows.seek(row.key)?.let((row as TextRow)::text)
    }

    /** Puts the caret where the latest change to the note wants it. */
    private fun place() {
        val caret = draft.caret ?: return
        if (!list.rows.isLaidOut) {
            list.rows.doOnLayout { it.post(::place) }
            return
        }
        draft.caret = null
        if (caret == Caret.NONE) {
            // It may stay in the title. The keyboard stays in any case, as in Keep.
            field?.takeUnless { it.id == R.id.editor_title }?.clearFocus()
            return
        }
        val known = rowOf(caret.field)?.let { list.rows.view(it.key) }?.isLaidOut == true
        val field = textOf(caret.field) as? EditorField ?: return
        // The list shows all of a row it had before, but of a new one no more than the caret needs.
        if (known) field.requestFocus() else field.focusInPlace()
        val length = field.length()
        val start = minOf(caret.at ?: length, length)
        field.setSelection(start, (caret.end ?: length).coerceIn(start, length))
        Typing.start(field)
    }

    /** Scrolls to a place that has these words, or to all of the item it is in if that fits. */
    fun reveal(spot: Spot, words: Regex) {
        if (!list.rows.isLaidOut) {
            list.rows.doOnLayout { it.post { reveal(spot, words) } }
            return
        }
        val text = textOf(spot.field) ?: return
        val layout = text.layout ?: return
        val part = words.findAll(text.text).elementAtOrNull(spot.index)?.range ?: return
        val bounds = Rect()
        text.getLineBounds(layout.getLineForOffset(part.last), bounds)
        val first = Rect()
        text.getLineBounds(layout.getLineForOffset(part.first), first)
        bounds.union(first)
        val room = list.rows.room
        val item = text.parent as? ItemView
        if (item != null && item.height + 2 * around <= room)
            bounds.union(bounds.left, -text.top, bounds.right, item.height - text.top)
        bounds.inset(0, -minOf(around, maxOf(0, (room - bounds.height()) / 2)))
        text.requestRectangleOnScreen(bounds, false)
    }

    private fun write(name: String, at: Int? = null) {
        draft.caret = Caret(name, at)
        place()
    }

    /** Goes on writing at the end of the note. */
    fun write() {
        if (!draft.current.isList) return write(Caret.BODY)
        rows
            .filterIsInstance<ItemRow>()
            .lastOrNull { it.place != Place.Checked && list.rows.view(it.key) != null }
            ?.let { write(it.field) }
    }

    /** Has the note take what is typed next, while its pictures stay in sight. */
    fun begin(): EditorField? {
        if (!list.rows.isLaidOut) {
            list.rows.doOnLayout { it.post { begin() } }
            return null
        }
        val row = rowOf(Caret.BODY) ?: return null
        val view = list.rows.seek(row.key) ?: return null
        val field = (row as TextRow).text(view) as? EditorField ?: return null
        field.focusInPlace()
        field.isQuiet = true
        Typing.start(field)
        return field
    }

    /** Takes the focus without having the list scroll for it. */
    private fun EditorField.focusInPlace() {
        revealOnFocusHint = false
        requestFocus()
        revealOnFocusHint = true
    }

    /** Goes from the title to what follows it. */
    fun enter() {
        val next = rows.find { it.key == Caret.BODY || it is ItemRow && it.place != Place.Checked }
        when {
            next is ItemRow -> write(next.field, 0)
            next != null -> write(Caret.BODY, 0)
            draft.current.rows("items").isEmpty() && draft.current.isList -> draft.add()
        }
    }

    /** Goes from an item to the end of the one before it, or to the start of the one after it. */
    fun leave(row: ItemRow, forward: Boolean): Boolean {
        val items = rows.filterIsInstance<ItemRow>().filter { it.place == row.place && !it.faded }
        val at = items.indexOfFirst { it.field == row.field }
        val next = items.getOrNull(if (forward) at + 1 else at - 1) ?: return false
        write(next.field, if (forward) 0 else null)
        return true
    }

    /** The item that has the caret. */
    private val item
        get() = field?.let(list.rows::rowOf) as? ItemRow

    /** Goes to the next item or the one before it, or to the first when none has the caret. */
    fun step(down: Boolean): Boolean {
        val items = rows.filterIsInstance<ItemRow>().filterNot { it.faded }
        val at = item?.let { now -> items.indexOfFirst { it.key == now.key } } ?: -1
        val next = if (at < 0) 0 else if (down) at + 1 else at - 1
        write((items.getOrNull(next) ?: return false).field)
        return true
    }

    /** Has the item with the caret change places with those around it. */
    fun move(down: Boolean): Boolean {
        val item = item?.takeIf { if (down) it.steps(down) else it.moves } ?: return false
        draft.step(item.id, down)
        return true
    }

    /** Puts the item with the caret [under] the one above it, or no longer so. */
    fun indent(under: Boolean): Boolean {
        val item = item?.takeIf { if (under) it.indents else it.outdents } ?: return false
        draft.indent(item.id, under)
        return true
    }

    /** Whether the field of this name has the caret, or is about to get it. */
    fun writes(name: String): Boolean {
        val next = draft.caret?.field ?: field?.let { list.rows.rowOf(it)?.key }
        return next == name
    }

    fun focused(field: EditorField, on: Boolean) {
        rests = false
        if (on || this.field == null) bars.showMarks()
        // The body of a list only stays while there is something in it or it is being written.
        if (!on && field.id == R.id.editor_body && draft.current.isList) root.post(::render)
    }

    fun styled(field: EditorField) {
        if (field === this.field) bars.showMarks()
    }

    /** Asks what to do with a link in the text. */
    fun linked(text: String, url: String) {
        dialog?.dismiss()
        dialog = look.askAboutLink(text, url)
    }

    fun say(@StringRes text: Int) = say(look.getString(text))

    fun say(text: String, action: String? = null, act: () -> Unit = {}) =
        notices.show(text, action, inEditor = true, act = act)

    /** Says why the note cannot be changed. */
    private fun refuse() {
        if (available) return say(R.string.ed_read_only)
        say(look.getString(R.string.ed_trashed), look.getString(R.string.restore)) {
            events.mutate("restore")
        }
    }

    /** Turns the text into a list, or the list into text. */
    fun convert(keepChecked: Boolean = true, keepText: Boolean = false) {
        if (editable) draft.convert(keepChecked, keepText)?.let(::say)
    }

    fun pin() {
        val pinned = note.optBoolean("pinned")
        if (note.optBoolean("archived") && !pinned) events.mutate("pin")
        else draft.update(content = false) { put("pinned", !pinned) }
    }

    fun showListMenu(button: View) {
        PopupMenu(look, button, Gravity.CENTER_VERTICAL, popupMenuStyle, 0).run {
            fun offer(@StringRes name: Int, act: () -> Unit) =
                menu.add(name).setOnMenuItemClickListener {
                    act()
                    true
                }
            offer(R.string.ed_hide_checks, events::toggleList)
            if (draft.current.rows("items").any { it.checked }) {
                offer(R.string.ed_uncheck, draft::uncheckAll)
                offer(R.string.ed_clear_checks, draft::removeChecked)
            }
            show()
        }
    }

    /** Where the caret is. */
    fun caret() = field?.caret

    /** Ends what the view has going on outside itself. */
    fun leave() {
        suggestions.close()
        dialog?.dismiss()
        notices.outOfEditor(host)
    }

    private companion object {
        /** How much of the height that is left the bar at the bottom may take. */
        const val BAR_MOST = .25f
    }
}
