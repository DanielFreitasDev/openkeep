package dev.openkeep.android

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.text.SpannableString
import android.text.Spanned.SPAN_INCLUSIVE_INCLUSIVE
import android.text.Spanned.SPAN_PRIORITY_SHIFT
import android.text.TextUtils
import android.text.style.AbsoluteSizeSpan
import android.text.style.StrikethroughSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.text.style.UnderlineSpan
import android.util.AttributeSet
import android.util.LruCache
import android.util.TypedValue
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.annotation.DrawableRes
import androidx.annotation.LayoutRes
import androidx.appcompat.R.attr.colorPrimary
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.children
import androidx.core.view.isNotEmpty
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.view.updatePaddingRelative
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.StaggeredGridLayoutManager
import com.google.android.flexbox.FlexboxLayout
import com.google.android.material.R.attr.colorOnSecondaryContainer
import com.google.android.material.R.attr.colorOnSurface
import com.google.android.material.R.attr.colorOnSurfaceVariant
import com.google.android.material.R.attr.colorOutlineVariant
import com.google.android.material.R.attr.colorSecondaryContainer
import com.google.android.material.R.attr.colorSurface
import com.google.android.material.card.MaterialCardView
import com.google.android.material.chip.Chip
import org.json.JSONObject

/** One row of the board's list. */
internal sealed class BoardRow(val key: String) {
    /** Why the last sync failed. */
    class Problem(val text: String) : BoardRow("problem")

    /** How long the trash keeps notes. */
    class Banner(val text: String) : BoardRow("banner")

    class Heading(val text: String, val spoken: String) : BoardRow("heading $text")

    class Note(val note: JSONObject) : BoardRow(note.id)
}

/**
 * A note on the board. While the note is open the editor stands in for its card, and the card's
 * place on the board stays empty.
 */
internal class BoardCard(context: Context, attrs: AttributeSet?) :
    MaterialCardView(context, attrs) {
    var absent = false
        set(value) {
            if (field == value) return
            field = value
            invalidate()
        }

    override fun draw(canvas: Canvas) {
        if (!absent) super.draw(canvas)
    }

    /** Draws the card on [canvas] whether or not it is absent from its place. */
    fun paint(canvas: Canvas) = super.draw(canvas)
}

/** What a card depends on besides its note. */
internal class CardLook(
    val account: Account,
    val dark: Boolean,
    /** The names of the labels by their ids. */
    val labels: Map<String, String>,
    val compact: Boolean = false,
    /** What was searched for. The card marks it. */
    val query: String = "",
)

/** Fills a card. The measurements, colors and wording are Keep's, unless a comment says so. */
internal class NoteHolder(val card: BoardCard) : RecyclerView.ViewHolder(card) {
    lateinit var note: JSONObject
        private set

    /** While the list fades the card in or moves it, touches on it do nothing. */
    var settling = false

    private val context = card.context
    private val images: CardImages = card.findViewById(R.id.card_images)
    private val interior: View = card.findViewById(R.id.card_interior)
    private val title: TextView = card.findViewById(R.id.card_title)
    private val body: View = card.findViewById(R.id.card_body)
    private val text: TextView = card.findViewById(R.id.card_text)
    private val items: LinearLayout = card.findViewById(R.id.card_items)
    private val more: TextView = card.findViewById(R.id.card_more)
    private val checked: TextView = card.findViewById(R.id.card_checked)
    private val details: FlexboxLayout = card.findViewById(R.id.card_details)
    private val reminderChip by lazy {
        LayoutInflater.from(context).inflate(R.layout.board_reminder_chip, details, false) as Chip
    }
    private val padding = context.resources.getDimensionPixelSize(R.dimen.board_padding)
    private val gap = context.pixels(8f)

    /** The color of the line around the card, which tells the note's own even over a drawing. */
    @ColorInt private var edge = 0
    private var background = ""

    init {
        title.keepType(16f, 500, contextual = false)
        text.keepType(14f, contextual = false)
        more.keepType(16f)
        checked.keepType(12f, tracking = CAPTION_TRACKING)
        checked.alpha = .71f
        // Keep drops the fraction of this one, which a layout file would round up.
        card.findViewById<View>(R.id.card_content).minimumHeight =
            context.resources.getDimensionPixelOffset(R.dimen.board_card_height)
    }

    /** Whether [next] is the note shown so far with nothing new but the time of its reminder. */
    fun isRetimed(next: JSONObject): Boolean {
        if (note.id != next.id || (note.reminder() == null) != (next.reminder() == null))
            return false
        return LOOKS.all { note.opt(it)?.toString() == next.opt(it)?.toString() }
    }

    fun bind(note: JSONObject, look: CardLook) {
        this.note = note
        card.setCardBackgroundColor(noteTint(note, look.dark) ?: context.themeColor(colorSurface))
        edge =
            noteTint(note.optString("color"), look.dark) ?: context.themeColor(colorOutlineVariant)
        card.cardElevation = 0f
        val pictures = if (look.compact) emptyList() else pictures(note, look.account)
        images.show(pictures, blankPicture(look.dark))
        if (images.isVisible) images.contentDescription = context.getString(R.string.image)

        val name = note.optString("title")
        title.isVisible = name.isNotEmpty()
        title.text = name.marked(look.query)
        title.maxLines = if (look.compact) 1 else Int.MAX_VALUE
        title.ellipsize = if (look.compact) TextUtils.TruncateAt.END else null

        val rows = note.rows("items").filterNot { it.optBoolean("checked") }
        val done = note.rows("items").size - rows.size
        val words = context.cardWords(note)
        val hasBody = words.isNotEmpty() || rows.isNotEmpty() || done > 0
        body.isVisible = hasBody
        if (hasBody) bindBody(words, rows, done, look)

        bindDetails(note, look)
        val hasDetails = details.isNotEmpty()
        val filled = title.isVisible || hasBody || hasDetails
        interior.isVisible = filled || pictures.isEmpty()
        title.updateLayoutParams<ViewGroup.MarginLayoutParams> {
            topMargin = padding
            bottomMargin = if (hasBody || hasDetails) gap else 0
        }
        body.updatePadding(
            top = if (title.isVisible) 0 else padding,
            bottom = if (hasDetails) gap else 0,
        )
        details.updatePadding(
            top = if (title.isVisible || hasBody) 0 else padding,
            bottom = if (filled) padding else 0,
        )
        val drawing = note.optString("background")
        if (background != drawing) {
            background = drawing
            interior.background =
                if (drawing in ArtDrawable)
                    ArtDrawable(
                        drawing,
                        ColorUtils.setAlphaComponent(context.themeColor(colorOnSurfaceVariant), 64),
                        context.pixels(80f),
                        context.pixels(4f),
                    )
                else null
            interior.minimumHeight = if (interior.background == null) 0 else context.pixels(64f)
        }
        card.contentDescription = context.spoken(note, look.account, look.labels)
        outline()
    }

    private fun bindBody(words: CharSequence, rows: List<JSONObject>, done: Int, look: CardLook) {
        // Keep leaves room for a pin at the end of a pinned note's first row.
        val pin = if (note.optBoolean("pinned")) context.pixels(24f) else 0
        val ink = if (look.dark) 1f else .71f
        text.isVisible = words.isNotEmpty()
        text.alpha = ink
        text.maxLines =
            if (look.compact) 1 else maxOf(1, context.pixels(BODY_DP) / maxOf(1, text.lineHeight))
        text.updatePaddingRelative(end = pin)
        text.text = words.marked(look.query)
        val shown = rows.take(if (look.compact) 1 else 10)
        while (items.childCount < shown.size) LayoutInflater.from(context)
            .inflate(R.layout.board_card_item, items)
            .also {
                items.getChildAt(items.childCount - 1).apply {
                    findViewById<TextView>(R.id.card_item_text).keepType(14f, contextual = false)
                    findViewById<ImageView>(R.id.card_item_box).imageAlpha = 140
                }
            }
        items.isVisible = shown.isNotEmpty()
        items.children.forEachIndexed { index, row ->
            val item = shown.getOrNull(index)
            row.isVisible = item != null
            if (item == null) return@forEachIndexed
            row.updatePaddingRelative(end = if (index == 0 && words.isEmpty()) pin else 0)
            row.findViewById<View>(R.id.card_item_indent).updateLayoutParams {
                width = if (item.optInt("indent") > 0) context.pixels(16f) else 0
            }
            row.findViewById<TextView>(R.id.card_item_text).apply {
                alpha = ink
                maxLines = if (look.compact) 1 else 3
                val html = item.optString("html")
                val written =
                    if (html.isEmpty()) context.bodySized(item.optString("text"))
                    else context.cardText(html)
                text = written.marked(look.query)
            }
        }
        more.isVisible = !look.compact && rows.size > shown.size
        checked.isVisible = !look.compact && done > 0
        if (done > 0)
            checked.text =
                context.resources.getQuantityString(R.plurals.board_checked_count, done, done)
    }

    private fun bindDetails(note: JSONObject, look: CardLook) {
        details.removeAllViews()
        if (look.compact) return
        val colors = ChipColors(context, note, look.dark)
        if (note.rows("attachments").any { it.optString("kind") == "audio" })
            details.addView(
                ImageView(context).apply {
                    setImageResource(R.drawable.board_play)
                    setColorFilter(context.themeColor(colorOnSurface))
                },
                context.pixels(24f),
                context.pixels(24f),
            )
        note.shownReminder()?.let { reminder ->
            Due(context, reminder).show(reminderChip, colors.reminderFill, colors.reminderInk)
            details.addView(reminderChip)
        }
        val tags = note.ids().mapNotNull { look.labels[it] }
        for (name in tags.fold()) details.addView(chip(name, colors.fill, colors.ink))
        if (note.has(REFUSED))
            details.addView(refusedSign(context), context.pixels(24f), context.pixels(24f))
        val people = note.people(look.account)
        val faces = if (people.size > 3) 2 else people.size
        for (email in people.take(faces)) details.addView(
            disc(
                email.take(1).uppercase(),
                12f,
                context.themeColor(colorSecondaryContainer),
                context.themeColor(colorOnSecondaryContainer),
            )
        )
        if (people.size > faces) {
            val others = people.size - faces
            details.addView(
                disc(
                    "+$others",
                    if (others > 9) 9f else 10f,
                    if (look.dark) Color.WHITE else 0x80000000.toInt(),
                    context.themeColor(colorSurface),
                )
            )
        }
        note.hiddenColor()?.let { color ->
            val swatch = ColorSwatch(context as BoardContext, color)
            swatch.isEnabled = false
            details.addView(swatch, context.pixels(24f), context.pixels(24f))
        }
    }

    /** Three names at most: the third stands for all that are left. */
    private fun List<String>.fold() = if (size <= 3) this else take(2) + "+${size - 2}"

    private fun chip(name: String, @ColorInt fill: Int, @ColorInt ink: Int) =
        TextView(context).apply {
            keepType(12f, tracking = CAPTION_TRACKING)
            text = name
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            gravity = Gravity.CENTER_VERTICAL
            setTextColor(ink)
            background = shape(R.drawable.board_chip, fill)
            val high = context.pixels(4f)
            setPadding(gap, high, gap, high)
        }

    private fun disc(name: String, size: Float, @ColorInt fill: Int, @ColorInt ink: Int) =
        TextView(context).apply {
            keepType(size)
            text = name
            gravity = Gravity.CENTER
            setTextColor(ink)
            background = shape(R.drawable.board_circle, fill)
            layoutParams = FlexboxLayout.LayoutParams(context.pixels(24f), context.pixels(24f))
        }

    private fun shape(@DrawableRes id: Int, @ColorInt fill: Int) =
        context.getDrawable(id)!!.mutate().apply { setTint(fill) }

    /** Shows whether the note is among the selected ones, without binding the card again. */
    fun choose(chosen: Boolean) {
        if (card.isSelected == chosen) return
        card.isSelected = chosen
        card.isActivated = chosen
        card.isPressed = chosen
        card.cardElevation = 0f
        outline()
    }

    private fun outline() {
        val width = context.pixels(if (card.isSelected) 3f else 1f)
        card.strokeColor = if (card.isSelected) context.themeColor(colorPrimary) else edge
        card.strokeWidth = width
        card.setContentPadding(width, width, width, width)
    }

    private companion object {
        /** A card shows as many lines of a text as fit in this height. */
        const val BODY_DP = 184f

        fun pictures(note: JSONObject, account: Account): List<Picture> =
            note
                .rows("attachments")
                .filter { it.isPicture }
                .take(6)
                .map {
                    val ratio = it.ratio.coerceIn(.2, 5.0)
                    Picture(it.id, account.file(it), ratio, it.optBoolean("pending"))
                }
    }
}

/** The card of [note] in words, as Keep has them read aloud. [labels] are their names by id. */
internal fun Context.spoken(note: JSONObject, account: Account, labels: Map<String, String>) =
    buildString {
        fun say(part: String) {
            append(part).append(". ")
        }
        val items = note.rows("items")
        val people = note.people(account)
        val name = note.optString("title")
        val words = cardWords(note)
        val attachments = note.rows("attachments")
        if (note.optBoolean("pinned")) say(getString(R.string.card_pinned))
        say(getString(if (note.isList) R.string.card_list else R.string.card_text))
        if (attachments.any { it.optString("kind") == "audio" }) say(getString(R.string.card_audio))
        if (attachments.any { it.isPicture }) say(getString(R.string.card_photo))
        if (name.isNotEmpty()) say(name)
        if (words.isNotEmpty()) say(words.toString())
        for (item in items) {
            val state =
                if (item.optBoolean("checked")) R.string.card_checked else R.string.card_unchecked
            say(item.optString("text") + ", " + getString(state))
        }
        if (words.isEmpty() && items.isEmpty()) say(getString(R.string.untitled))
        note.shownReminder()?.let { say(Due(this@spoken, it).spoken) }
        if (people.isNotEmpty()) say(getString(R.string.card_shared, people.joinToString()))
        for (id in note.ids()) labels[id]?.let { say(getString(R.string.card_label, it)) }
        val color = colors.indexOf(note.optString("color"))
        if (color > 0)
            say(
                getString(R.string.card_color, resources.getStringArray(R.array.color_names)[color])
            )
        val drawing = art.indexOf(note.optString("background"))
        if (drawing > 0)
            say(
                getString(
                    R.string.card_theme,
                    resources.getStringArray(R.array.background_names)[drawing],
                )
            )
    }

/** The addresses of all who have the note besides whoever is signed in. */
private fun JSONObject.people(account: Account) =
    rows("collaborators").map { it.optString("email") }.filter { it != account.email }

/** What a card shows of the text of [note]. */
internal fun Context.cardWords(note: JSONObject): CharSequence {
    if (note.optBoolean("locked")) return getString(R.string.locked)
    val words = cardText(note.optString("bodyHtml"))
    val says = note.optString("title").isNotEmpty() || note.rows("items").isNotEmpty()
    if (says || words.isNotEmpty()) return words
    // Pictures are not told apart from other files, so a card with only a file names it.
    val file = note.rows("attachments").firstOrNull { it.optString("kind") == "file" }
    return file?.optString("filename").orEmpty()
}

/** How large a text is, in sp, and the titles within it. */
internal enum class TextSizes(val text: Float, val title: Float, val main: Float) {
    /** Among other notes. */
    CARD(14f, 16f, 18f),
    /** By itself, as in the editor. */
    NOTE(16f, 20f, 24f),
}

private val decoded = LruCache<Triple<String, TextSizes, Int>, CharSequence>(200)

/** A body with its marks, for views that only show it. */
internal fun Context.cardText(html: String, sizes: TextSizes = TextSizes.CARD): CharSequence {
    // The device may show all text larger from one moment to the next.
    val key = Triple(html, sizes, cardSize(sizes.text))
    decoded[key]?.let {
        return it
    }
    val text =
        decodeBody(html) { tag ->
            when (tag) {
                "strong" -> StyleSpan(Typeface.BOLD)
                "em" -> StyleSpan(Typeface.ITALIC)
                "u" -> UnderlineSpan()
                "s" -> StrikethroughSpan()
                "code" -> TypefaceSpan("monospace")
                "h1" -> AbsoluteSizeSpan(cardSize(sizes.main))
                in headings -> AbsoluteSizeSpan(cardSize(sizes.title))
                else -> null
            }
        }
    // Blank lines count as text only around some.
    return (if (text.isBlank()) "" else bodySized(text, sizes)).also { decoded.put(key, it) }
}

/**
 * Keep's cards get the size of their text from the note, cut down to whole pixels, while the view
 * around it rounds. An empty line keeps the view's size.
 */
internal fun Context.bodySized(
    text: CharSequence,
    sizes: TextSizes = TextSizes.CARD,
): CharSequence {
    if (text.isEmpty()) return text
    // The priority puts this size under those of the headings.
    val flags = SPAN_INCLUSIVE_INCLUSIVE or (1 shl SPAN_PRIORITY_SHIFT)
    return SpannableString(text).apply {
        setSpan(AbsoluteSizeSpan(cardSize(sizes.text)), 0, length, flags)
    }
}

private fun Context.cardSize(sp: Float) =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, resources.displayMetrics).toInt()

/** Marks every place [query] occurs in, which Keep does in its search results. */
private fun CharSequence.marked(query: String): CharSequence {
    if (query.isEmpty()) return this
    val words = Regex(Regex.escape(query), RegexOption.IGNORE_CASE)
    return SpannableString(this).apply { mark(words) }
}

/** What of a note its card shows, besides the reminder. */
private val LOOKS =
    listOf(
        "title",
        "bodyHtml",
        "items",
        "attachments",
        "color",
        "background",
        "labelIds",
        "collaborators",
        REFUSED,
        "locked",
    )

/** A row of a list with notes: a card, or something else that goes all the way across. */
internal fun boardRow(
    @LayoutRes layout: Int,
    parent: ViewGroup,
    context: Context = parent.context,
): RecyclerView.ViewHolder {
    val view = LayoutInflater.from(context).inflate(layout, parent, false)
    if (view is BoardCard) return NoteHolder(view)
    view.updateLayoutParams<StaggeredGridLayoutManager.LayoutParams> { isFullSpan = true }
    return object : RecyclerView.ViewHolder(view) {}
}

internal fun TextView.show(heading: BoardRow.Heading, first: Boolean) {
    keepType(12f, 500, tracking = CAPTION_TRACKING)
    setTextColor(context.themeColor(colorOnSurface))
    text = heading.text
    contentDescription = heading.spoken
    // Keep cuts these down to whole pixels instead of rounding them.
    val top = (if (first) 4 else 12) * resources.displayMetrics.density
    updatePadding(top = top.toInt())
    setOnClickListener(null)
    isClickable = false
    ViewCompat.setAccessibilityHeading(this, true)
}

/** The board's list: notes under their headings, after whatever notice the screen starts with. */
internal class BoardAdapter(private val pane: BoardPane) :
    RecyclerView.Adapter<RecyclerView.ViewHolder>() {
    /** The rows on screen, in the order a drag may have left them. */
    val rows = ArrayList<BoardRow>()
    private val ids = HashMap<String, Long>()

    init {
        setHasStableIds(true)
    }

    fun show(next: List<BoardRow>) {
        rows.clear()
        rows.addAll(next)
        // Like Keep's cursor adapter. The stable ids tell the list what stayed, left or moved.
        @Suppress("NotifyDataSetChanged") notifyDataSetChanged()
    }

    override fun getItemCount() = rows.size

    override fun getItemId(position: Int) = ids.getOrPut(rows[position].key) { ids.size.toLong() }

    override fun getItemViewType(position: Int) =
        when (rows[position]) {
            is BoardRow.Note -> R.layout.board_card
            is BoardRow.Banner -> R.layout.board_banner
            is BoardRow.Heading,
            is BoardRow.Problem -> R.layout.board_heading
        }

    override fun onCreateViewHolder(parent: ViewGroup, type: Int) =
        boardRow(type, parent).also { if (it is NoteHolder) pane.listen(it) }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        val view = holder.itemView
        when (val row = rows[position]) {
            is BoardRow.Note -> {
                holder as NoteHolder
                val retimed = holder.card.isSelected && holder.isRetimed(row.note)
                holder.bind(row.note, pane.page.look)
                pane.settle(holder)
                // As in the reference, a chosen card looks pressed from when its note changes until
                // it is touched. A new time for the reminder is no such change.
                if (!retimed) holder.card.isPressed = holder.card.isSelected
            }
            is BoardRow.Heading -> (view as TextView).show(row, first = position == 0)
            is BoardRow.Problem -> {
                view as TextView
                view.keepType(14f)
                view.setTextColor(view.context.themeColor(androidx.appcompat.R.attr.colorError))
                view.text = row.text
                view.contentDescription = null
                view.updatePadding(top = view.context.pixels(12f))
                view.setOnClickListener { pane.events.retry() }
                ViewCompat.setAccessibilityHeading(view, false)
            }
            is BoardRow.Banner -> {
                view.findViewById<TextView>(R.id.banner_text).apply {
                    keepType(14f, tracking = CAPTION_TRACKING)
                    text = row.text
                }
                view.findViewById<View>(R.id.banner_close).setOnClickListener {
                    pane.events.closeBanner()
                }
            }
        }
    }

    // A card may come back from the list's cache without being bound again.
    override fun onViewAttachedToWindow(holder: RecyclerView.ViewHolder) {
        if (holder is NoteHolder) pane.settle(holder)
    }
}
