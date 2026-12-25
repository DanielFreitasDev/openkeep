package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.LayerDrawable
import android.os.Build
import android.util.AttributeSet
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.annotation.DrawableRes
import androidx.annotation.LayoutRes
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.core.graphics.drawable.toDrawable
import androidx.core.view.ViewCompat
import androidx.core.view.doOnLayout
import androidx.core.view.isInvisible
import androidx.core.view.updatePaddingRelative
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.SimpleItemAnimator
import com.google.android.material.R as MaterialR
import com.google.android.material.R.attr.colorOnSurfaceVariant
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.shape.MaterialShapeDrawable

/** A row of a sheet over an open note. */
internal sealed class SheetRow(@param:LayoutRes val layout: Int) {
    /** Shows the row in a [view] made from its layout. */
    abstract fun show(view: View)

    /** Something to do with the note. */
    class Action(
        @param:DrawableRes private val icon: Int,
        @param:StringRes private val name: Int,
        private val enabled: Boolean = true,
        private val act: () -> Unit,
    ) : SheetRow(R.layout.sheet_action) {
        override fun show(view: View) {
            val picture: ImageView = view.findViewById(R.id.sheet_icon)
            picture.setImageResource(icon)
            picture.imageAlpha = if (enabled) 255 else (FADED * 255).toInt()
            val text: TextView = view.findViewById(R.id.sheet_text)
            text.setText(name)
            text.alpha = if (enabled) 1f else FADED
            view.setOnClickListener { act() }
            view.isEnabled = enabled
        }
    }

    /** When the note was last changed. */
    class Edited(private val text: String) : SheetRow(R.layout.sheet_edited) {
        override fun show(view: View) {
            (view as TextView).text = text
        }
    }

    /** What heads the times to be reminded at. */
    class RemindMe : SheetRow(R.layout.sheet_remind) {
        override fun show(view: View) {
            // As in Keep, a popup has the room for the line but not the line.
            val inPopup = view.resources.getBoolean(R.bool.editor_popups)
            view.findViewById<View>(R.id.sheet_line).isInvisible = inPopup
        }
    }

    /** A [time] to be reminded at, and what that is called. */
    class Time(private val name: String, private val time: String, private val act: () -> Unit) :
        SheetRow(R.layout.sheet_time) {
        override fun show(view: View) {
            view.findViewById<TextView>(R.id.sheet_text).text = name
            view.findViewById<TextView>(R.id.sheet_time).text = time
            view.setOnClickListener { act() }
        }
    }

    class Colors(private val chosen: String, private val choose: (String) -> Unit) :
        SheetRow(R.layout.sheet_colors) {
        override fun show(view: View) =
            view.findViewById<ColorStrip>(R.id.sheet_colors).show(chosen, choose)
    }

    class Backgrounds(private val chosen: String, private val choose: (String) -> Unit) :
        SheetRow(R.layout.sheet_backgrounds) {
        override fun show(view: View) =
            view.findViewById<ArtStrip>(R.id.sheet_backgrounds).show(chosen, choose)
    }

    private companion object {
        const val FADED = .38f
    }
}

private class SheetHolder(view: View) : RecyclerView.ViewHolder(view)

private class SheetRows : RecyclerView.Adapter<SheetHolder>() {
    private var rows = emptyList<SheetRow>()

    init {
        setHasStableIds(true)
    }

    @SuppressLint("NotifyDataSetChanged")
    fun show(next: List<SheetRow>) {
        rows = next
        notifyDataSetChanged()
    }

    override fun getItemCount() = rows.size

    override fun getItemId(position: Int) = position.toLong()

    override fun getItemViewType(position: Int) = rows[position].layout

    override fun onCreateViewHolder(parent: ViewGroup, layout: Int) =
        SheetHolder(LayoutInflater.from(parent.context).inflate(layout, parent, false))

    override fun onBindViewHolder(holder: SheetHolder, position: Int) =
        rows[position].show(holder.itemView)
}

/**
 * One of Keep's sheets for an open note, which takes on the color of the note. It keeps [clear] of
 * the bars and the camera at the edges of the window.
 */
internal class NoteSheet(look: BoardContext, clear: Boolean) : BottomSheetDialog(look) {
    private val adapter = SheetRows()

    init {
        @SuppressLint("InflateParams")
        val list = LayoutInflater.from(look).inflate(R.layout.note_sheet, null) as RecyclerView
        list.layoutManager = LinearLayoutManager(look)
        list.adapter = adapter
        setContentView(list)
        behavior.state = BottomSheetBehavior.STATE_EXPANDED
        // Where the sheet has a dark bar at the bottom, the window has to see to the insets itself.
        if (clear && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S_V2)
            window?.let {
                ViewCompat.setOnApplyWindowInsetsListener(it.decorView) { decor, insets ->
                    val edges = insets.edges
                    decor.setPadding(edges.left, edges.top, edges.right, 0)
                    insets
                }
            }
    }

    /** Has the sheet show these [rows] on this [color]. */
    fun show(rows: List<SheetRow>, @ColorInt color: Int) {
        adapter.show(rows)
        val fill = ColorStateList.valueOf(color)
        // Its background comes along with the first layout.
        findViewById<View>(MaterialR.id.design_bottom_sheet)?.doOnLayout {
            (it.background as? MaterialShapeDrawable)?.fillColor = fill
        }
    }
}

/** A corner of the window that [view] is in, and how far from it something goes. */
internal class Corner(val view: View, val gravity: Int, val x: Int, val y: Int)

/**
 * The same in a popup, which is what Keep has on large screens. There is one for as long as the
 * note is open: it still knows how far its colors were scrolled when it comes up again.
 */
internal class NotePopup(private val look: BoardContext) :
    PopupWindow(
        LayoutInflater.from(look).inflate(R.layout.note_popup, null),
        ViewGroup.LayoutParams.WRAP_CONTENT,
        ViewGroup.LayoutParams.WRAP_CONTENT,
        true,
    ) {
    private val adapter = SheetRows()
    private val back = contentView.background.mutate() as GradientDrawable

    init {
        val list: RecyclerView = contentView.findViewById(R.id.popup_rows)
        list.layoutManager = LinearLayoutManager(look)
        list.adapter = adapter
        inputMethodMode = INPUT_METHOD_NOT_NEEDED
        animationStyle = android.R.style.Animation_Dialog
    }

    /** Has the popup show these [rows], on this [color] if the note has one. */
    fun show(rows: List<SheetRow>, @ColorInt color: Int?) {
        adapter.show(rows)
        contentView.backgroundTintList = color?.let(ColorStateList::valueOf)
    }

    /** Opens it at this corner. A [wide] one has rows of colors rather than a menu. */
    fun open(at: Corner, wide: Boolean) {
        back.cornerRadius = look.pixels(if (wide) 28f else 4f).toFloat()
        elevation = look.pixels(if (wide) 1f else 3f).toFloat()
        showAtLocation(at.view, at.gravity, at.x, at.y)
    }
}

/** Shows these [rows] in a sheet of this [color] until it is closed. */
@Composable
internal fun ShowSheet(
    look: BoardContext,
    rows: List<SheetRow>,
    @ColorInt color: Int,
    close: () -> Unit,
) {
    // Keep sees to the edges when it opens a sheet, and not when one comes back after a turn of the
    // device. It then lies in the middle of the whole window.
    var opened by rememberSaveable { mutableStateOf(false) }
    val sheet = remember { NoteSheet(look, clear = !opened) }
    LaunchedEffect(Unit) { opened = true }
    ShowDialog(sheet, close)
    SideEffect { sheet.show(rows, color) }
}

/** Shows these [rows] in a [popup] of this [color], if any, until it is closed. */
@Composable
internal fun ShowPopup(
    popup: NotePopup,
    rows: List<SheetRow>,
    @ColorInt color: Int?,
    /** Whether these are rows of colors rather than a menu. */
    wide: Boolean,
    place: () -> Corner,
    close: () -> Unit,
) {
    val closing by rememberUpdatedState(close)
    SideEffect { popup.show(rows, color) }
    DisposableEffect(popup) {
        popup.setOnDismissListener { closing() }
        popup.open(place(), wide)
        onDispose {
            popup.setOnDismissListener(null)
            popup.dismiss()
        }
    }
}

/**
 * The room on either side of a color in a row of them: as much as has the last one in sight cut in
 * half, which shows that there are more. In a wide row they all fit.
 */
internal fun colorMargin(width: Int, color: Int, gap: Int, side: Int, count: Int): Int {
    val fit = (width - 2 * side + 2 * gap) / (color + 2 * gap)
    return if (fit > count) (width - 2 * side - count * color) / (2 * (count - 1))
    else ((width - side - (fit + .5f) * color) / (2 * fit)).toInt()
}

/** The colors for a note, in one row. */
internal class ColorStrip(context: Context, attrs: AttributeSet?) :
    HorizontalScrollView(context, attrs) {
    private val swatches = colors.map { ColorSwatch(context as BoardContext, it) }
    private val size = context.pixels(48f)
    private val side = context.pixels(12f)
    private val inPopup = resources.getBoolean(R.bool.editor_popups)
    private var margin = -1
    private var chosen: String? = null

    init {
        val row = LinearLayout(context)
        row.clipChildren = false
        row.updatePaddingRelative(end = side)
        for (swatch in swatches) row.addView(swatch, size, size)
        addView(row)
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        space(MeasureSpec.getSize(widthMeasureSpec))
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    private fun space(width: Int) {
        val next =
            if (inPopup) context.pixels(4f)
            else colorMargin(width, size, context.pixels(8f), side, swatches.size)
        if (next == margin || width == 0) return
        margin = next
        val high = context.pixels(4f)
        swatches.forEachIndexed { index, swatch ->
            val place = swatch.layoutParams as LinearLayout.LayoutParams
            // Keep does not mirror these.
            place.leftMargin = if (index == 0) 0 else margin
            place.rightMargin = if (index == swatches.lastIndex) 0 else margin
            place.topMargin = high
            place.bottomMargin = high
            swatch.layoutParams = place
        }
    }

    fun show(color: String, choose: (String) -> Unit) {
        swatches.zip(colors) { swatch, name ->
            swatch.chosen = name == color
            swatch.setOnClickListener { choose(name) }
        }
        if (color == chosen) return
        chosen = color
        val from = scrollX
        post { reveal(maxOf(0, colors.indexOf(color)), from) }
    }

    /** Scrolls to a color that is out of sight, and all the way when it is at an end. */
    private fun reveal(index: Int, from: Int) {
        val mirrored = layoutDirection == LAYOUT_DIRECTION_RTL
        val place = if (mirrored) swatches.lastIndex - index else index
        val left = (if (mirrored) side else paddingStart) + place * (size + 2 * margin) - from
        val beyond = left + size + (if (mirrored) paddingStart else side) - width
        when {
            left < 0 -> if (place == 0) fullScroll(FOCUS_LEFT) else smoothScrollBy(left, 0)
            beyond > 0 ->
                if (place == swatches.lastIndex) fullScroll(FOCUS_RIGHT)
                else smoothScrollBy(beyond, 0)
        }
    }
}

/** The drawings for the background of a note, in one row. */
internal class ArtStrip(context: Context, attrs: AttributeSet?) : RecyclerView(context, attrs) {
    private val look = context as BoardContext
    private val names = resources.getStringArray(R.array.background_names)
    private val line = LinearLayoutManager(context, HORIZONTAL, false)
    private val drawings = Drawings()
    private var chosen = -1
    private var choose: (String) -> Unit = {}

    init {
        layoutManager = line
        adapter = drawings
        (itemAnimator as SimpleItemAnimator).supportsChangeAnimations = false
    }

    fun show(name: String, choose: (String) -> Unit) {
        this.choose = choose
        val index = maxOf(0, art.indexOf(name))
        if (index == chosen) return
        val old = chosen
        chosen = index
        if (old >= 0) drawings.notifyItemChanged(old)
        drawings.notifyItemChanged(index)
        val first = line.findFirstCompletelyVisibleItemPosition()
        if (first < 0 || index !in first..line.findLastCompletelyVisibleItemPosition())
            line.scrollToPositionWithOffset(index, 0)
    }

    /** What stands for the background. The view makes it round. */
    private fun sample(name: String): Drawable {
        val fill =
            artTint(name, look.dark)
                ?: return InsetDrawable(
                    look.getDrawable(R.drawable.editor_no_image)!!.mutate().apply {
                        setTint(look.themeColor(colorOnSurfaceVariant))
                    },
                    look.pixels(15f),
                )
        return LayerDrawable(arrayOf(fill.toDrawable(), look.sceneSample(name)))
    }

    private class Holder(view: View) : ViewHolder(view)

    private inner class Drawings : Adapter<Holder>() {
        override fun getItemCount() = art.size

        override fun onCreateViewHolder(parent: ViewGroup, type: Int) =
            Holder(LayoutInflater.from(look).inflate(R.layout.sheet_background, parent, false))

        override fun onBindViewHolder(holder: Holder, position: Int) {
            val on = position == chosen
            val ring = GradientDrawable()
            ring.shape = GradientDrawable.OVAL
            ring.surround(look, on)
            holder.itemView.run {
                findViewById<ImageView>(R.id.background_ring).setImageDrawable(ring)
                findViewById<View>(R.id.background_check).isInvisible = !on
                findViewById<ImageView>(R.id.background_art).run {
                    setImageDrawable(sample(art[position]))
                    isSelected = on
                    contentDescription = look.getString(R.string.ed_theme_swatch, names[position])
                    tooltipText = contentDescription
                    setOnClickListener { choose(art[position]) }
                }
            }
        }
    }
}
