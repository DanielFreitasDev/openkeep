package dev.openkeep.android

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp
import androidx.core.graphics.PathParser as Paths
import androidx.core.graphics.withTranslation

// The nine ORIGINAL background illustrations shared with the Web client
// (apps/web/src/components/notes/NoteBackground.tsx, DECISIONS #5): line art on a 64 unit
// canvas, stroked with the tint: each stroke's path and its width. Regenerate from that file
// instead
// of editing by hand.
private val drawings =
    mapOf(
        "groceries" to
            listOf(
                "M8 18h6l7 26h30l6-20H19" to 3f,
                "M22 52a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z" to 3f,
                "M42 52a4 4 0 1 0 8 0a4 4 0 1 0 -8 0z" to 3f,
                "M32 12c3-5 9-5 12 0M38 8v14" to 2.5f,
            ),
        "food" to
            listOf(
                "M16 36a16 16 0 1 0 32 0a16 16 0 1 0 -32 0z" to 3f,
                "M23 36a9 9 0 1 0 18 0a9 9 0 1 0 -18 0z" to 2f,
                "M8 20v16M12 20v16M10 36v10M56 20c-4 0-6 6-6 12v14" to 3f,
            ),
        "music" to
            listOf(
                "M22 46V14l24-6v32" to 3f,
                "M10 46a6 6 0 1 0 12 0a6 6 0 1 0 -12 0z" to 3f,
                "M34 40a6 6 0 1 0 12 0a6 6 0 1 0 -12 0z" to 3f,
            ),
        "recipes" to
            listOf(
                "M20 8c0 6-6 8-6 14a10 10 0 0 0 20 0c0-6-6-8-6-14" to 2.5f,
                "M24 36v18M14 54h20M40 12h16v40H40z" to 3f,
                "M44 20h8M44 28h8M44 36h8" to 2f,
            ),
        "notes" to
            listOf(
                "M16 10h28a4 4 0 0 1 4 4v36a4 4 0 0 1 -4 4h-28a4 4 0 0 1 -4 -4v-36a4 4 0 0 1 4 -4z" to
                    3f,
                "M20 22h20M20 30h20M20 38h12" to 2.5f,
                "M42 44l10 10" to 3f,
            ),
        "places" to
            listOf(
                "M32 54s-16-14-16-26a16 16 0 0 1 32 0c0 12-16 26-16 26z" to 3f,
                "M26 28a6 6 0 1 0 12 0a6 6 0 1 0 -12 0z" to 3f,
            ),
        "travel" to
            listOf(
                "M10 44l44-24M30 32l-4-18 6-2 8 16" to 3f,
                "M34 38l14 8 4-4-10-12" to 3f,
                "M8 54h48" to 2.5f,
            ),
        "video" to
            listOf(
                "M12 16h26a4 4 0 0 1 4 4v22a4 4 0 0 1 -4 4h-26a4 4 0 0 1 -4 -4v-22a4 4 0 0 1 4 -4z" to
                    3f,
                "M42 26l14-8v26l-14-8" to 3f,
            ),
        "celebration" to
            listOf(
                "M18 30L10 54l24-8" to 3f,
                "M24 24l16 16" to 2.5f,
                "M40 12l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM52 32l4 4M46 46l6 4" to 2.5f,
            ),
    )

internal val BackgroundArt: Map<String, ImageVector> by lazy {
    drawings.mapValues { (name, strokes) ->
        ImageVector.Builder(name, 64.dp, 64.dp, 64f, 64f)
            .apply {
                for ((d, width) in strokes) addPath(
                    PathParser().parsePathString(d).toNodes(),
                    fill = null,
                    stroke = SolidColor(Color.Black),
                    strokeLineWidth = width,
                    strokeLineCap = StrokeCap.Round,
                    strokeLineJoin = StrokeJoin.Round,
                )
            }
            .build()
    }
}

/** The same art behind a card: [size] px square, [gap] px from the bottom end corner. */
internal class ArtDrawable(name: String, color: Int, private val size: Int, private val gap: Int) :
    Drawable() {
    private val strokes =
        drawings.getValue(name).map { (d, width) -> Paths.createPathFromPathData(d) to width }
    private val paint =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }

    override fun draw(canvas: Canvas) {
        val left =
            if (layoutDirection == android.view.View.LAYOUT_DIRECTION_RTL) gap
            else bounds.width() - gap - size
        canvas.withTranslation(
            bounds.left + left.toFloat(),
            (bounds.bottom - gap - size).toFloat(),
        ) {
            scale(size / 64f, size / 64f)
            for ((path, width) in strokes) {
                paint.strokeWidth = width
                drawPath(path, paint)
            }
        }
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
    }

    override fun setColorFilter(filter: ColorFilter?) {
        paint.colorFilter = filter
    }

    @Deprecated("Deprecated in Java") override fun getOpacity() = PixelFormat.TRANSLUCENT

    companion object {
        operator fun contains(name: String) = name in drawings
    }
}
