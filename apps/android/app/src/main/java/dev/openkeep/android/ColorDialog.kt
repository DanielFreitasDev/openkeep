package dev.openkeep.android

import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.util.TypedValue
import android.view.LayoutInflater
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TableLayout
import android.widget.TableRow
import android.widget.TextView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.core.view.isVisible
import com.google.android.material.R.attr.colorOnSurfaceVariant
import com.google.android.material.R.attr.colorOutline
import com.google.android.material.R.attr.colorSurface
import com.google.android.material.shape.MaterialShapeDrawable
import com.google.android.material.shape.ShapeAppearanceModel
import org.json.JSONObject

/** Keep's dialog for the color of [notes] selected on the board. A choice closes it. */
@Composable
internal fun PickColor(notes: List<JSONObject>, choose: (String) -> Unit, close: () -> Unit) {
    val context = boardContext()
    val dialog = remember { ColorDialog(context, notes.commonColor(), choose) }
    ShowDialog(dialog, close)
}

/** The color all these notes have, or null when they differ. */
internal fun List<JSONObject>.commonColor(): String? =
    map { it.optString("color", "default") }.distinct().singleOrNull()

private class ColorDialog(context: BoardContext, chosen: String?, choose: (String) -> Unit) :
    Dialog(context) {
    init {
        // The window's shadow follows this shape; the content paints it.
        val corner = context.pixels(28f).toFloat()
        window?.setBackgroundDrawable(
            MaterialShapeDrawable(ShapeAppearanceModel.builder().setAllCornerSizes(corner).build())
                .apply { fillColor = null }
        )
        setContentView(R.layout.color_dialog)
        findViewById<TextView>(R.id.color_title).keepType(24f, display = true)
        val names = context.resources.getStringArray(R.array.color_names)
        val table: TableLayout = findViewById(R.id.color_table)
        val gap = context.pixels(8f)
        val size = context.pixels(48f)
        colors.indices.chunked(4).forEachIndexed { row, indices ->
            val line = TableRow(context)
            line.clipChildren = false
            line.clipToPadding = false
            // The colors wind from row to row, as they do in Keep.
            for (index in if (row % 2 == 0) indices else indices.reversed()) {
                val color = colors[index]
                val swatch = ColorSwatch(context, color, names[index], color == chosen)
                swatch.setOnClickListener {
                    choose(color)
                    dismiss()
                }
                val place = TableRow.LayoutParams(size, size)
                place.setMargins(gap, gap, gap, gap)
                line.addView(swatch, place)
            }
            table.addView(line)
        }
    }
}

/** One color to choose: a circle of it, with a ring and a check mark on the [chosen] one. */
@SuppressLint("ViewConstructor")
private class ColorSwatch(context: BoardContext, color: String, name: String, chosen: Boolean) :
    FrameLayout(context) {
    init {
        clipChildren = false
        clipToPadding = false
        LayoutInflater.from(context).inflate(R.layout.color_swatch, this)
        val tint = noteTint(obj("color" to color), context.dark)
        val circle = GradientDrawable()
        circle.shape = GradientDrawable.OVAL
        circle.setColor(tint ?: context.themeColor(colorSurface))
        val density = resources.displayMetrics.density
        if (chosen)
            circle.setStroke(
                (2 * density).toInt(),
                context.themeColor(androidx.appcompat.R.attr.colorPrimary),
            )
        else circle.setStroke(density.toInt(), context.themeColor(colorOutline))
        findViewById<ImageView>(R.id.swatch_color).setImageDrawable(circle)
        findViewById<ImageView>(R.id.swatch_none).apply {
            isVisible = tint == null
            setColorFilter(context.themeColor(colorOnSurfaceVariant))
        }
        findViewById<ImageView>(R.id.swatch_check).isVisible = chosen
        setBackgroundResource(context.resource(android.R.attr.selectableItemBackgroundBorderless))
        contentDescription =
            context.getString(
                if (chosen) R.string.ed_color_swatch_selected else R.string.ed_color_swatch,
                name,
            )
        tooltipText = contentDescription
    }
}

/** The resource that [attribute] of the theme stands for. */
private fun Context.resource(attribute: Int): Int =
    TypedValue().also { theme.resolveAttribute(attribute, it, true) }.resourceId
