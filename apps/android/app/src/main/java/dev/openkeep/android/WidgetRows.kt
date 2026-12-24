package dev.openkeep.android

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import androidx.annotation.IdRes
import androidx.annotation.LayoutRes
import androidx.core.graphics.createBitmap
import com.bumptech.glide.Glide
import com.bumptech.glide.load.MultiTransformation
import com.bumptech.glide.load.resource.bitmap.CenterCrop
import com.bumptech.glide.load.resource.bitmap.GranularRoundedCorners
import com.bumptech.glide.signature.ObjectKey
import kotlin.math.sqrt
import org.json.JSONObject

/** Gives the launcher the rows of the lists in the widgets. */
class WidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory =
        WidgetRows(applicationContext, checkNotNull(intent.data?.lastPathSegment).toInt())
}

/** The rows of a widget: several notes, or the parts of a single one. */
internal class WidgetRows(private val c: Context, private val id: Int) :
    RemoteViewsService.RemoteViewsFactory {
    /** One row. No two of them in a list have the same [id]. */
    private class Row(val id: Long, val views: () -> RemoteViews)

    private var rows = emptyList<Row>()

    override fun onCreate() = Unit

    @Synchronized
    override fun onDataSetChanged() {
        val choice = WidgetChoice.of(c, id)
        val account = Account.saved(c).find { it.key == choice?.account }
        rows =
            when {
                account == null || choice == null -> emptyList()
                choice.several -> collection(account, account.chosen(choice))
                else -> account.chosen(choice).firstOrNull()?.let { parts(account, it) }.orEmpty()
            }
    }

    private fun collection(account: Account, notes: List<JSONObject>): List<Row> {
        val shown = notes.take(Widgets.NOTES_MAX)
        val labels = account.db.labels().associate { it.id to it.name }
        val pictures = WidgetPictures(c, id, account, shown, step = 4)
        val cards =
            shown.mapIndexed { index, note ->
                Row(index.toLong()) { card(account, note, labels, pictures) }
            }
        if (notes.size == shown.size) return cards
        return cards +
            Row(shown.size.toLong()) {
                layout(R.layout.widget_row_more).apply {
                    setOnClickFillInIntent(
                        R.id.widget_touch,
                        Intent().setData(boardAddress(account.key)),
                    )
                }
            }
    }

    private fun layout(@LayoutRes layout: Int) = RemoteViews(c.packageName, layout)

    /** One of several notes. */
    private fun card(
        account: Account,
        note: JSONObject,
        labels: Map<String, String>,
        pictures: WidgetPictures,
    ): RemoteViews {
        val name = note.optString("title")
        val words = c.cardWords(note)
        val isPictured = pictures.of(note).isNotEmpty()
        val isPinned = note.optBoolean("pinned")
        val hasAudio = note.hasAudio
        val hint = if (hasAudio) c.getString(R.string.widget_add_audio) else ""
        val card =
            layout(
                when {
                    note.isList -> R.layout.widget_row_list
                    isPictured -> R.layout.widget_row_photo
                    else -> R.layout.widget_row_text
                }
            )
        card.fill(c, R.id.widget_row, note, plain = PLAIN)
        card.setTextViewText(R.id.widget_title, name)
        card.shows(R.id.widget_title, name.isNotEmpty())
        // The rows are used for one note after another: whatever may differ has to be set each
        // time.
        if (note.isList || isPictured) pictures.show(card, note, atEdges = !note.isList)

        val items = note.rows("items")
        val says: Boolean
        if (note.isList) {
            says = name.isNotEmpty() || items.isNotEmpty()
            card.shows(R.id.widget_words, says)
            card.shows(R.id.widget_text, !says && hint.isNotEmpty())
            card.setTextViewText(R.id.widget_text, hint)
            card.ink(c, R.id.widget_text, HINT.first, HINT.second)
            addItems(card, items, inset = isPinned && name.isEmpty())
        } else {
            says = name.isNotEmpty() || words.isNotEmpty() || isPictured
            val text = if (says) words else hint
            val color = if (says) INK else HINT
            card.setTextViewText(R.id.widget_text, text)
            card.shows(R.id.widget_text, text.isNotEmpty())
            card.ink(c, R.id.widget_text, color.first, color.second)
            card.shows(R.id.widget_words, says || text.isNotEmpty())
        }
        // The pin is beside what comes first. Keep cuts these to whole pixels and rounds all
        // others.
        val near = cut(4f)
        val end = if (isPinned) cut(24f) else near
        card.pad(R.id.widget_title, start = near, top = near, end = end)
        if (name.isEmpty()) card.pad(R.id.widget_text, start = near, top = near, end = end)
        else {
            val side = c.pixels(4f)
            card.pad(R.id.widget_text, start = side, end = side, bottom = c.pixels(6f))
        }
        card.shows(R.id.widget_pin, isPinned)

        val isShared = note.sharees().isNotEmpty()
        card.shows(R.id.widget_signs, hasAudio || isShared)
        card.shows(R.id.widget_dots, says)
        card.shows(R.id.widget_audio, hasAudio)
        card.shows(R.id.widget_people, isShared)

        card.setContentDescription(R.id.widget_touch, c.spoken(note, account, labels))
        card.setOnClickFillInIntent(
            R.id.widget_touch,
            Intent().setData(noteAddress(note.id, account.key)),
        )
        return card
    }

    /** The first items that are still to be done, and how many are not. */
    private fun addItems(card: RemoteViews, items: List<JSONObject>, inset: Boolean) {
        val open = items.filterNot { it.checked }
        val shown = open.take(c.resources.getInteger(R.integer.widget_items))
        card.removeAllViews(R.id.widget_items)
        for ((index, item) in shown.withIndex()) {
            val row = layout(R.layout.widget_row_item)
            row.setTextViewText(R.id.widget_item_text, c.itemText(item, TextSizes.CARD))
            val near = c.pixels(4f)
            val start = if (item.under) near + c.pixels(16f) else near
            val end = near + c.pixels(12f)
            row.pad(R.id.widget_item, start, top = near, end = end, bottom = near)
            // The pin of a note without a title is beside its first item.
            row.pad(R.id.widget_item_text, end = if (index == 0 && inset) cut(20f) else 0)
            card.addView(R.id.widget_items, row)
        }
        val done = items.size - open.size
        card.shows(R.id.widget_ellipsis, open.size > shown.size)
        card.shows(R.id.widget_checked, done > 0)
        if (done > 0)
            card.setTextViewText(
                R.id.widget_checked,
                c.resources.getQuantityString(R.plurals.widget_more_checked, done, done),
            )
    }

    /** All of a note, in the order of the editor. */
    private fun parts(account: Account, note: JSONObject): List<Row> = buildList {
        val address = noteAddress(note.id, account.key)
        val opens = Intent(NoteWidget.OPEN).setData(address)
        val pictures = WidgetPictures(c, id, account, listOf(note))
        val title = note.optString("title")
        val body = c.cardText(note.optString("bodyHtml"), TextSizes.NOTE)
        val list = Checklist(note.rows("items").toMutableList())
        val apart = account.setting("moveCheckedToBottom")

        if (pictures.of(note).isNotEmpty())
            add(
                Row(-1) {
                    layout(R.layout.widget_pictures).apply {
                        pictures.show(this, note, atEdges = true)
                        setOnClickFillInIntent(R.id.widget_pictures, opens)
                    }
                }
            )
        if (title.isNotEmpty())
            add(
                Row(-2) {
                    layout(R.layout.widget_note_title).apply {
                        setTextViewText(R.id.widget_title, title)
                        setOnClickFillInIntent(R.id.widget_title, opens)
                    }
                }
            )
        /** Without a title, a text or an item at the top keeps away from the edge. */
        fun leads(key: Long) = first().id == key
        if (body.isNotEmpty())
            add(
                Row(-3) {
                    layout(R.layout.widget_note_text).apply {
                        setTextViewText(R.id.widget_text, body)
                        val side = c.pixels(12f)
                        pad(R.id.widget_text, side, if (leads(-3)) side else c.pixels(8f), side)
                        setOnClickFillInIntent(R.id.widget_text, opens)
                    }
                }
            )
        fun line(item: JSONObject, faded: Boolean) {
            // An item that is not checked shows once more over the checked ones under it.
            val key = (item.id.hashCode().toLong() and 0xffffffffL) + if (faded) 1L shl 32 else 0
            val touch = Intent(NoteWidget.CHECK).setData(address).putExtra(NoteWidget.ITEM, item.id)
            add(Row(key) { itemRow(item, faded, leads(key), opens, touch) })
        }
        if (!apart) for (item in list.items) line(item, faded = false)
        else {
            for (item in list.items) if (!item.checked) line(item, faded = false)
            val done = list.items.count { it.checked }
            val isFolded = NoteWidget.isFolded(c, id)
            if (done > 0) add(Row(-4) { checkedHead(done, isFolded) })
            if (!isFolded) for ((item, isHead) in list.checked()) line(item, faded = isHead)
        }
        val hasAudio = note.hasAudio
        val isShared = note.sharees().isNotEmpty()
        if (hasAudio || isShared)
            add(
                Row(-5) {
                    layout(R.layout.widget_note_signs).apply {
                        shows(R.id.widget_audio, hasAudio)
                        shows(R.id.widget_people, isShared)
                    }
                }
            )
    }

    /** An item, which is [faded] if it only shows what the ones after it belong to. */
    private fun itemRow(
        item: JSONObject,
        faded: Boolean,
        leads: Boolean,
        opens: Intent,
        checks: Intent,
    ) =
        layout(R.layout.widget_note_item).apply {
            val text = c.itemText(item, TextSizes.NOTE)
            val color = if (item.checked || faded) DONE else INK
            val alpha = if (item.checked || faded) .5f else 1f
            setTextViewText(R.id.widget_item_text, text)
            shows(R.id.widget_item_text, text.isNotEmpty())
            ink(c, R.id.widget_item_text, color.first, color.second)
            val strikes = if (item.checked) Paint.STRIKE_THRU_TEXT_FLAG else 0
            setInt(R.id.widget_item_text, "setPaintFlags", Paint.ANTI_ALIAS_FLAG or strikes)
            if (Build.VERSION.SDK_INT >= 31) {
                setCompoundButtonChecked(R.id.widget_item_box, item.checked)
                setFloat(R.id.widget_item_box, "setAlpha", alpha)
            } else {
                val box = if (item.checked) R.drawable.widget_box_checked else R.drawable.widget_box
                setImageViewResource(R.id.widget_item_box, box)
                setInt(R.id.widget_item_box, "setImageAlpha", (alpha * 255).toInt())
            }
            setBoolean(R.id.widget_item_box, "setEnabled", !faded)
            // Keep's has no name, so nobody who cannot see it knows what it checks.
            setContentDescription(R.id.widget_item_box, text)
            pad(
                R.id.widget_item,
                start = if (item.under) c.pixels(16f) else 0,
                top = if (leads) c.pixels(12f) else 0,
                end = c.pixels(12f),
            )
            setOnClickFillInIntent(R.id.widget_item_box, checks)
            setOnClickFillInIntent(R.id.widget_item, opens)
        }

    /** The line over the checked items, which shows or hides them. */
    private fun checkedHead(done: Int, isFolded: Boolean) =
        layout(R.layout.widget_note_checked).apply {
            val fold = if (isFolded) R.string.widget_unfold else R.string.widget_fold
            val icon = if (isFolded) R.drawable.editor_fold else R.drawable.editor_expand
            setContentDescription(R.id.widget_fold, c.getString(fold))
            setImageViewResource(R.id.widget_fold, icon)
            setTextViewText(
                R.id.widget_text,
                c.resources.getQuantityString(R.plurals.widget_checked, done, done),
            )
            val folds = Intent(NoteWidget.FOLD).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
            setOnClickFillInIntent(R.id.widget_checked, folds)
        }

    private fun RemoteViews.shows(@IdRes view: Int, on: Boolean) =
        setViewVisibility(view, if (on) View.VISIBLE else View.GONE)

    private fun RemoteViews.pad(
        @IdRes view: Int,
        start: Int = 0,
        top: Int = 0,
        end: Int = 0,
        bottom: Int = 0,
    ) {
        val mirrored = c.resources.configuration.layoutDirection == View.LAYOUT_DIRECTION_RTL
        setViewPadding(
            view,
            if (mirrored) end else start,
            top,
            if (mirrored) start else end,
            bottom,
        )
    }

    private fun cut(dp: Float) = (dp * c.resources.displayMetrics.density).toInt()

    @Synchronized override fun getCount() = rows.size

    @Synchronized override fun getItemId(position: Int) = rows.getOrNull(position)?.id ?: 0

    @Synchronized
    override fun getViewAt(position: Int): RemoteViews? =
        // The launcher may still ask for a row that is no more.
        rows.getOrNull(position)?.views?.invoke()

    override fun getLoadingView(): RemoteViews? = null

    /** As many layouts as one list may have. */
    override fun getViewTypeCount() = 7

    override fun hasStableIds() = true

    override fun onDestroy() = Unit

    private companion object {
        /** Colors by day and by night. */
        val PLAIN = Color.WHITE to 0xff202124.toInt()
        val INK = 0xff202124.toInt() to Color.WHITE
        val HINT = 0x4d000000 to 0xff9aa0a6.toInt()
        val DONE = 0x4d000000 to 0x4dffffff
    }
}

private val JSONObject.hasAudio
    get() = rows("attachments").any { it.optString("kind") == "audio" }

private fun Context.itemText(item: JSONObject, sizes: TextSizes): CharSequence {
    val html = item.optString("html")
    return if (html.isEmpty()) bodySized(item.optString("text"), sizes) else cardText(html, sizes)
}

/**
 * The pictures of [notes], as large as the widget [id] can show them all at once. Their sizes are
 * whole multiples of [step]: Keep shows several notes with pictures of a quarter of the size, and
 * the height of their cards comes from it.
 */
private class WidgetPictures(
    private val c: Context,
    id: Int,
    private val account: Account,
    private val notes: List<JSONObject>,
    private val step: Int = 1,
) {
    /** The width of the widget, which all its pictures side by side fill. */
    private val width: Int
    private val scale: Float

    init {
        val screen = c.resources.displayMetrics
        val options = AppWidgetManager.getInstance(c).getAppWidgetOptions(id)
        val widest = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH)
        width =
            if (widest > 0) c.pixels(widest.toFloat())
            else (minOf(screen.widthPixels, screen.heightPixels) * .8f).toInt()
        val needed =
            notes.sumOf { note ->
                val count = of(note).size
                if (count == 0) 0L else size(count).let { (wide, high) -> 4L * count * wide * high }
            }
        // The system gives a widget room for one and a half screens of pictures.
        val room = 6L * screen.widthPixels * screen.heightPixels * 9 / 10
        scale = if (needed > room) sqrt(room.toFloat() / needed) else 1f
    }

    /** The pictures of the first row, which has three at most and the rows after it all three. */
    fun of(note: JSONObject): List<JSONObject> {
        val all = note.rows("attachments").filter { it.isPicture }
        return if (all.isEmpty()) all else all.take((all.size - 1) % VIEWS.size + 1)
    }

    /** The width and the height of each of [count] pictures. One by itself is not a square. */
    private fun size(count: Int): Pair<Int, Int> {
        val wide = width / count + 1
        val high = if (count == 1) (wide * .66f).toInt() else wide
        return wide / step * step to high / step * step
    }

    /** Puts the pictures of [note] into [card], whose corners they reach if they are [atEdges]. */
    fun show(card: RemoteViews, note: JSONObject, atEdges: Boolean) {
        val shown = of(note)
        card.setViewVisibility(
            R.id.widget_pictures,
            if (shown.isEmpty()) View.GONE else View.VISIBLE,
        )
        for ((index, view) in VIEWS.withIndex()) {
            val picture = shown.getOrNull(index)
            card.setViewVisibility(view, if (picture == null) View.GONE else View.VISIBLE)
            if (picture == null) continue
            val (wide, high) = size(shown.size)
            val corners =
                if (!atEdges || Build.VERSION.SDK_INT >= 31) null
                else Pair(index == 0, index == shown.lastIndex)
            card.setImageViewBitmap(
                view,
                read(picture, (wide * scale).toInt(), (high * scale).toInt(), corners)
                    ?: blank(wide, high),
            )
        }
    }

    /**
     * Reads a picture for a place of this size. From Android 12 on the card itself has round
     * corners. Before that the pictures at its [corners] have to be round there.
     */
    private fun read(
        picture: JSONObject,
        wide: Int,
        high: Int,
        corners: Pair<Boolean, Boolean>?,
    ): Bitmap? {
        val file = account.file(picture)
        if (!file.exists()) return null
        val radius = c.resources.getDimension(R.dimen.widget_corners_small) * scale
        val round =
            corners?.let { (left, right) ->
                GranularRoundedCorners(if (left) radius else 0f, if (right) radius else 0f, 0f, 0f)
            }
        val shape = if (round == null) CenterCrop() else MultiTransformation(CenterCrop(), round)
        return runCatching {
                Glide.with(c)
                    .asBitmap()
                    .load(file)
                    .signature(ObjectKey("${file.length()}/${file.lastModified()}"))
                    .transform(shape)
                    .submit(maxOf(1, wide), maxOf(1, high))
                    .get()
            }
            .getOrNull()
    }

    /** Keeps the place of a picture that is not on this device yet, in the color behind it. */
    private fun blank(wide: Int, high: Int) = createBitmap(maxOf(1, wide / 16), maxOf(1, high / 16))

    private companion object {
        val VIEWS = listOf(R.id.widget_picture_1, R.id.widget_picture_2, R.id.widget_picture_3)
    }
}
