package dev.openkeep.android

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import androidx.annotation.ColorInt
import androidx.compose.ui.geometry.Rect
import androidx.core.graphics.createBitmap
import java.util.IdentityHashMap
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

@ColorInt internal const val PAPER = 0xfffafafa.toInt()

/** The most pixels along a side of a photo to draw on, and of the picture of a drawing. */
internal const val PICTURE_SIDE_MAX = 2048

/**
 * Paints pages and what is drawn on them, in the units of the page. It holds on to the outlines of
 * the strokes, which take a while to work out.
 */
internal class InkPainter {
    private val ink = Paint(Paint.ANTI_ALIAS_FLAG)
    private val plain = Paint(Paint.FILTER_BITMAP_FLAG)
    private val dots =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
        }
    private var outlines = IdentityHashMap<InkStroke, List<Path>>()

    /** Forgets the outlines of all other strokes. */
    fun keep(strokes: List<InkStroke>) {
        val next = IdentityHashMap<InkStroke, List<Path>>(strokes.size)
        for (stroke in strokes) outlines[stroke]?.let { next[stroke] = it }
        outlines = next
    }

    fun paper(canvas: Canvas, page: DrawingPage, photo: Bitmap?) {
        val room = RectF(0f, 0f, page.width.toFloat(), page.height.toFloat())
        plain.color = PAPER
        canvas.drawRect(room, plain)
        if (photo != null) canvas.drawBitmap(photo, null, room, plain)
    }

    /** Prints the grid of [page] in the part that is [seen], where a unit is [zoom] pixels. */
    fun grid(canvas: Canvas, page: DrawingPage, seen: RectF, zoom: Float) {
        if (page.grid == Grid.None) return
        val step = page.step
        val columns = floor(seen.left / step).toInt()..ceil(seen.right / step).toInt()
        val rows = floor(seen.top / step).toInt()..ceil(seen.bottom / step).toInt()
        if (page.grid == Grid.Dots) {
            val places = FloatArray(2 * columns.count() * rows.count())
            var i = 0
            for (row in rows) for (column in columns) {
                places[i++] = column * step
                places[i++] = row * step
            }
            dots.color = GRID_DOT
            dots.strokeWidth = step * DOT_WIDTH
            canvas.drawPoints(places, dots)
            return
        }
        // Less than two pixels make a line fainter rather than thinner, or it would flicker.
        val wide = step * LINE_WIDTH * zoom
        val half = maxOf(wide, 2f) / 2 / zoom
        ink.color = if (page.grid == Grid.Rules) GRID_RULE else GRID_SQUARE
        ink.alpha = (255 * minOf(1f, wide / 2)).roundToInt()
        for (row in rows) canvas.drawRect(
            seen.left,
            row * step - half,
            seen.right,
            row * step + half,
            ink,
        )
        if (page.grid == Grid.Squares)
            for (column in columns) {
                val x = column * step
                canvas.drawRect(x - half, seen.top, x + half, seen.bottom, ink)
            }
    }

    fun stroke(canvas: Canvas, stroke: InkStroke) =
        paint(canvas, stroke, outlines.getOrPut(stroke) { stroke.outline() })

    /** Paints a stroke that is still being drawn, so that its outline is worth nothing later. */
    fun passing(canvas: Canvas, stroke: InkStroke) = paint(canvas, stroke, stroke.outline())

    private fun paint(canvas: Canvas, stroke: InkStroke, outline: List<Path>) {
        ink.color = stroke.color
        // A highlighter lets through what is under it, and that is darker where it crosses itself.
        if (stroke.tool == Tool.Highlighter) ink.alpha = SHEER
        for (layer in outline) canvas.drawPath(layer, ink)
    }

    private fun InkStroke.outline() =
        shape.map { parts ->
            Path().apply {
                for (part in parts) when (part) {
                    is Disc -> addCircle(part.x, part.y, part.radius, Path.Direction.CW)
                    is Polygon -> {
                        val corners = part.corners
                        moveTo(corners[0], corners[1])
                        for (i in 2 until corners.size step 2) lineTo(corners[i], corners[i + 1])
                        close()
                    }
                }
            }
        }

    companion object {
        private const val SHEER = 51

        private const val GRID_SQUARE = 0xffdddddd.toInt()
        private const val GRID_RULE = 0xffa9caec.toInt()
        private const val GRID_DOT = 0xffcccccc.toInt()

        /** How wide the lines and the dots are, as parts of the step from one to the next. */
        private const val LINE_WIDTH = 1.1f / 35
        private const val DOT_WIDTH = 3.87f / 35

        /**
         * The picture of [area] of a page, with [scale] pixels to a unit. As in Keep on phones, the
         * grid is not a part of it.
         */
        fun picture(page: DrawingPage, photo: Bitmap?, area: Rect, scale: Float): Bitmap {
            val most = PICTURE_SIDE_MAX / maxOf(area.width, area.height)
            val large = minOf(scale, most)
            val picture =
                createBitmap(
                    (area.width * large).roundToInt().coerceAtLeast(1),
                    (area.height * large).roundToInt().coerceAtLeast(1),
                )
            val canvas = Canvas(picture)
            canvas.scale(large, large)
            canvas.translate(-area.left, -area.top)
            val painter = InkPainter()
            painter.paper(canvas, page, photo)
            for (stroke in page.strokes) if (stroke.bounds.overlaps(area))
                painter.stroke(canvas, stroke)
            return picture
        }
    }
}
