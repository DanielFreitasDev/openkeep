package dev.openkeep.android

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.text.SpannableString
import android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
import android.text.Spanned.SPAN_INCLUSIVE_INCLUSIVE
import android.text.Spanned.SPAN_PRIORITY_SHIFT
import android.text.TextUtils
import android.text.style.AbsoluteSizeSpan
import android.text.style.BackgroundColorSpan
import android.text.style.ForegroundColorSpan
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
import androidx.appcompat.R.attr.colorPrimary
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.children
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.view.updatePaddingRelative
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.StaggeredGridLayoutManager
import coil.load
import com.google.android.flexbox.FlexboxLayout
import com.google.android.material.R.attr.colorOnSecondaryContainer
import com.google.android.material.R.attr.colorOnSurface
import com.google.android.material.R.attr.colorOnSurfaceVariant
import com.google.android.material.R.attr.colorOutlineVariant
import com.google.android.material.R.attr.colorSecondaryContainer
import com.google.android.material.R.attr.colorSurface
import com.google.android.material.card.MaterialCardView
import com.google.android.material.chip.Chip
import java.io.File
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

/** A card's pictures, up to six of them: rows of three under a first row with the remainder. */
internal class CardImages(context: Context, attrs: AttributeSet?) : ViewGroup(context, attrs) {
    /** [ratio] is the picture's width over its height. */
    class Picture(val file: File, val ratio: Double)

    private val gap = context.pixels(4f)
    private var pictures = emptyList<Picture>()

    fun show(next: List<Picture>, @ColorInt blank: Int) {
        pictures = next
        isVisible = next.isNotEmpty()
        while (childCount > next.size) removeViewAt(childCount - 1)
        while (childCount < next.size) addView(
            ImageView(context).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        )
        next.forEachIndexed { index, picture ->
            val view = getChildAt(index) as ImageView
            // The file may only arrive with a later sync.
            val version = picture.file.path to picture.file.lastModified()
            if (view.tag == version) return@forEachIndexed
            view.tag = version
            view.load(picture.file) {
                crossfade(300)
                placeholder(ColorDrawable(blank))
                error(ColorDrawable(blank))
            }
        }
        requestLayout()
    }

    /** Gives every picture its place in [width] and returns the height they take. */
    private inline fun arrange(width: Int, place: (View, Int, Int, Int, Int) -> Unit): Int {
        var first = 0
        var top = 0
        while (first < pictures.size) {
            val row = pictures.drop(first).take(if (first == 0) (pictures.size - 1) % 3 + 1 else 3)
            val height = ((width - (row.size - 1) * gap) / row.sumOf { it.ratio }).toInt()
            var left = 0
            row.forEachIndexed { index, picture ->
                val last = index == row.lastIndex
                val right = if (last) width else left + (height * picture.ratio).toInt()
                place(getChildAt(first + index), left, top, right, top + height)
                left = right + gap
            }
            first += row.size
            top += height + gap
        }
        return maxOf(0, top - gap)
    }

    override fun onMeasure(widthSpec: Int, heightSpec: Int) {
        val width = MeasureSpec.getSize(widthSpec)
        val height =
            arrange(width) { view, left, top, right, bottom ->
                view.measure(
                    MeasureSpec.makeMeasureSpec(right - left, MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(bottom - top, MeasureSpec.EXACTLY),
                )
            }
        setMeasuredDimension(width, height)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        arrange(right - left) { view, l, t, r, b -> view.layout(l, t, r, b) }
    }
}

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

    /** The color of the note's own, or null when it has none. */
    @ColorInt private var tint: Int? = null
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

    fun bind(note: JSONObject, page: BoardPage) {
        this.note = note
        tint = noteTint(note, page.dark)
        card.setCardBackgroundColor(tint ?: context.themeColor(colorSurface))
        card.cardElevation = 0f
        val query = if (page.searching) page.query.trim() else ""
        val attachments = note.rows("attachments")
        val pictures = if (page.compact) emptyList() else pictures(note, page.account)
        images.show(pictures, if (page.dark) 0xff3c4043.toInt() else 0xffe8eaed.toInt())
        if (images.isVisible) images.contentDescription = context.getString(R.string.image)

        val name = note.optString("title")
        title.isVisible = name.isNotEmpty()
        title.text = name.marked(query)
        title.maxLines = if (page.compact) 1 else Int.MAX_VALUE
        title.ellipsize = if (page.compact) TextUtils.TruncateAt.END else null

        val rows = note.rows("items").filterNot { it.optBoolean("checked") }
        val done = note.rows("items").size - rows.size
        // Pictures are not told apart from other files, so a card with only a file names it.
        val file = attachments.firstOrNull { it.optString("kind") !in pictureKinds + "audio" }
        val written =
            when {
                note.optBoolean("locked") -> context.getString(R.string.locked)
                else -> context.cardText(note.optString("bodyHtml"))
            }
        val words =
            if (written.isEmpty() && name.isEmpty() && note.rows("items").isEmpty())
                file?.optString("filename").orEmpty()
            else written
        val hasBody = words.isNotEmpty() || rows.isNotEmpty() || done > 0
        body.isVisible = hasBody
        if (hasBody) bindBody(words, rows, done, page, query)

        bindDetails(note, page)
        val hasDetails = details.childCount > 0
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
        }
        card.contentDescription = spoken(note, page, words, attachments)
        outline()
    }

    private fun bindBody(
        words: CharSequence,
        rows: List<JSONObject>,
        done: Int,
        page: BoardPage,
        query: String,
    ) {
        // Keep leaves room for a pin at the end of a pinned note's first row.
        val pin = if (note.optBoolean("pinned")) context.pixels(24f) else 0
        val ink = if (page.dark) 1f else .71f
        text.isVisible = words.isNotEmpty()
        text.alpha = ink
        text.maxLines =
            if (page.compact) 1 else maxOf(1, context.pixels(BODY_DP) / maxOf(1, text.lineHeight))
        text.updatePaddingRelative(end = pin)
        text.text = words.marked(query)
        val shown = rows.take(if (page.compact) 1 else 10)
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
                maxLines = if (page.compact) 1 else 3
                val html = item.optString("html")
                val written =
                    if (html.isEmpty()) context.bodySized(item.optString("text"))
                    else context.cardText(html)
                text = written.marked(query)
            }
        }
        more.isVisible = !page.compact && rows.size > shown.size
        checked.isVisible = !page.compact && done > 0
        if (done > 0)
            checked.text =
                context.resources.getQuantityString(R.plurals.board_checked_count, done, done)
    }

    private fun bindDetails(note: JSONObject, page: BoardPage) {
        details.removeAllViews()
        if (page.compact) return
        val colors = ChipColors(context, tint, page.dark)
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
            Due(context, reminder).show(reminderChip, colors)
            details.addView(reminderChip)
        }
        val tags = note.ids().mapNotNull { page.labels[it] }
        for (name in tags.fold()) details.addView(chip(name, colors.fill, colors.ink))
        val people = note.people(page.account)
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
                    if (page.dark) Color.WHITE else 0x80000000.toInt(),
                    context.themeColor(colorSurface),
                )
            )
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
        card.strokeColor =
            if (card.isSelected) context.themeColor(colorPrimary)
            else tint ?: context.themeColor(colorOutlineVariant)
        card.strokeWidth = width
        card.setContentPadding(width, width, width, width)
    }

    /** The card in words, as Keep has them read aloud. */
    private fun spoken(
        note: JSONObject,
        page: BoardPage,
        words: CharSequence,
        attachments: List<JSONObject>,
    ) = buildString {
        fun say(part: String) {
            append(part).append(". ")
        }
        val items = note.rows("items")
        val people = note.people(page.account)
        val name = note.optString("title")
        if (note.optBoolean("pinned")) say(context.getString(R.string.card_pinned))
        val list = note.optString("type") == "list"
        say(context.getString(if (list) R.string.card_list else R.string.card_text))
        if (attachments.any { it.optString("kind") == "audio" })
            say(context.getString(R.string.card_audio))
        if (attachments.any { it.optString("kind") in pictureKinds })
            say(context.getString(R.string.card_photo))
        if (name.isNotEmpty()) say(name)
        if (words.isNotEmpty()) say(words.toString())
        for (item in items) {
            val state =
                if (item.optBoolean("checked")) R.string.card_checked else R.string.card_unchecked
            say(item.optString("text") + ", " + context.getString(state))
        }
        if (name.isEmpty() && words.isEmpty() && items.isEmpty())
            say(context.getString(R.string.untitled))
        note.shownReminder()?.let { say(Due(context, it).spoken) }
        if (people.isNotEmpty()) say(context.getString(R.string.card_shared, people.joinToString()))
        for (id in note.ids()) page.labels[id]?.let {
            say(context.getString(R.string.card_label, it))
        }
        if (tint != null) {
            val names = context.resources.getStringArray(R.array.color_names)
            say(
                context.getString(
                    R.string.card_color,
                    names[colors.indexOf(note.optString("color"))],
                )
            )
        }
        val drawing = art.indexOf(note.optString("background"))
        if (drawing > 0) say(context.resources.getStringArray(R.array.background_names)[drawing])
    }

    private companion object {
        val pictureKinds = setOf("image", "drawing")

        /** A card shows as many lines of a text as fit in this height. */
        const val BODY_DP = 184f

        fun JSONObject.people(account: Account) =
            rows("collaborators").map { it.optString("email") }.filter { it != account.email }

        fun pictures(note: JSONObject, account: Account): List<CardImages.Picture> {
            val attachments = note.rows("attachments")
            // A drawing over a photo stands for both.
            val covered =
                attachments
                    .filterNot { it.isNull("photoAttachmentId") }
                    .map { it.optString("photoAttachmentId") }
            return attachments
                .filter { it.optString("kind") in pictureKinds && it.id !in covered }
                .take(6)
                .map {
                    val width = it.optInt("width")
                    val height = it.optInt("height")
                    val ratio = if (width > 0 && height > 0) width.toDouble() / height else 1.0
                    CardImages.Picture(account.file(it.id), ratio.coerceIn(.2, 5.0))
                }
        }

        /** What a chip looks like on a note with a color: that color under a veil of white. */
    }
}

private val decoded = LruCache<String, CharSequence>(200)

/** A body as cards show it: marks as they are, headings a little larger than the text. */
private fun Context.cardText(html: String): CharSequence {
    decoded[html]?.let {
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
                "h1" -> AbsoluteSizeSpan(cardSize(18f))
                "h2",
                "h3",
                "h4",
                "h5",
                "h6" -> AbsoluteSizeSpan(cardSize(16f))
                else -> null
            }
        }
    return bodySized(text.trim()).also { decoded.put(html, it) }
}

/**
 * Keep's cards get the size of their text from the note, cut down to whole pixels, while the view
 * around it rounds. An empty line keeps the view's size.
 */
private fun Context.bodySized(text: CharSequence): CharSequence {
    if (text.isEmpty()) return text
    // The priority puts this size under those of the headings.
    val flags = SPAN_INCLUSIVE_INCLUSIVE or (1 shl SPAN_PRIORITY_SHIFT)
    return SpannableString(text).apply {
        setSpan(AbsoluteSizeSpan(cardSize(14f)), 0, length, flags)
    }
}

private fun Context.cardSize(sp: Float) =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, resources.displayMetrics).toInt()

/** Marks every place [query] occurs in, which Keep does in its search results. */
private fun CharSequence.marked(query: String): CharSequence {
    if (query.isEmpty()) return this
    var at = indexOf(query, ignoreCase = true)
    if (at < 0) return this
    val marked = SpannableString(this)
    while (at >= 0) {
        val end = at + query.length
        marked.setSpan(BackgroundColorSpan(0xfffdd663.toInt()), at, end, SPAN_EXCLUSIVE_EXCLUSIVE)
        marked.setSpan(ForegroundColorSpan(Color.BLACK), at, end, SPAN_EXCLUSIVE_EXCLUSIVE)
        at = indexOf(query, end, ignoreCase = true)
    }
    return marked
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

    override fun onCreateViewHolder(parent: ViewGroup, type: Int): RecyclerView.ViewHolder {
        val view = LayoutInflater.from(parent.context).inflate(type, parent, false)
        if (view is BoardCard) return NoteHolder(view).also(pane::listen)
        view.updateLayoutParams<StaggeredGridLayoutManager.LayoutParams> { isFullSpan = true }
        return object : RecyclerView.ViewHolder(view) {}
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        val view = holder.itemView
        when (val row = rows[position]) {
            is BoardRow.Note -> {
                holder as NoteHolder
                holder.bind(row.note, pane.page)
                pane.settle(holder)
                // A chosen card looks pressed once its note has changed, until it is touched.
                holder.card.isPressed = holder.card.isSelected
            }
            is BoardRow.Heading -> {
                view as TextView
                view.keepType(12f, 500, tracking = CAPTION_TRACKING)
                view.setTextColor(view.context.themeColor(colorOnSurface))
                view.text = row.text
                view.contentDescription = row.spoken
                // Keep cuts these down to whole pixels instead of rounding them.
                val top = (if (position == 0) 4 else 12) * view.resources.displayMetrics.density
                view.updatePadding(top = top.toInt())
                view.setOnClickListener(null)
                view.isClickable = false
                ViewCompat.setAccessibilityHeading(view, true)
            }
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
