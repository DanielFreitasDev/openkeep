package dev.openkeep.android

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.ui.geometry.Rect
import org.json.JSONArray
import org.json.JSONObject

/** The shortest and the longest that a side of a page may be for the server. */
private const val PAGE_SIDE_MIN = 16
internal const val PAGE_SIDE_MAX = 8192

/** The most strokes on a page that the server takes. */
internal const val STROKES_MAX = 2000

/** What the paper is printed with. */
internal enum class Grid(
    val key: String,
    @param:StringRes val label: Int,
    @param:DrawableRes val icon: Int,
) {
    Squares("squares", R.string.grid_squares, R.drawable.grid_squares),
    Dots("dots", R.string.grid_dots, R.drawable.grid_dots),
    Rules("rules", R.string.grid_rules, R.drawable.grid_rules),
    None("none", R.string.grid_none, R.drawable.grid_none),
}

/** Everything on a page at one moment. It stays as it is: whoever changes it gets another one. */
internal class DrawingPage(
    val width: Int,
    val height: Int,
    val strokes: List<InkStroke> = emptyList(),
    val grid: Grid = Grid.None,
    /** The attachment that the ink is on, unless that is paper. */
    val photo: String? = null,
    /** What else the server has of it. */
    private val rest: JSONObject? = null,
) {
    /** The room that all of the ink takes up; null without any. */
    val ink: Rect? by lazy(LazyThreadSafetyMode.PUBLICATION) { room(strokes) }

    /** How far apart the lines or the dots of the grid are. */
    val step: Float
        get() {
            val own = rest?.optDouble(STEP, 0.0) ?: 0.0
            return when {
                own > 0 -> own.toFloat()
                // The server only knows the name of the grid, so that this can only be a guess.
                photo != null || width <= UPRIGHT_WIDTH_MAX -> width * GRID_PIXELS / 1080f
                width <= PHONE_WIDTH_MAX -> width * GRID_PIXELS / 2400f
                grid == Grid.Rules -> 32f
                else -> 24f
            }
        }

    /** Whether the page cannot get any longer. */
    val isLongest
        get() = height >= longest

    private val longest
        get() = minOf(PAGE_SIDE_MAX, LONGEST * width)

    fun with(
        strokes: List<InkStroke> = this.strokes,
        grid: Grid = this.grid,
        height: Int = this.height,
    ) = DrawingPage(width, height, strokes, grid, photo, rest)

    /**
     * The page with room to go on below the ink, of which [before] was there when the last change
     * began. [screenful] is how much of the page is as high as the screen. A photo stays as it is.
     */
    fun grown(before: List<InkStroke>, screenful: Float): DrawingPage {
        if (photo != null) return this
        val depth = room(before)?.bottom ?: minOf(height.toFloat(), screenful)
        val wished = (depth + ROOM_BELOW * screenful).toInt().coerceAtMost(longest)
        return if (wished > height) with(height = wished) else this
    }

    /** Where the screenful begins that shows the ink when the drawing opens. */
    fun start(screenful: Float): Float {
        val top = ink?.top ?: return 0f
        return if (top <= screenful) 0f else top - MARGIN * width
    }

    /** The part that stands for the drawing on its note: a screenful, or more for longer ones. */
    fun excerpt(screenful: Float): Rect {
        val ink = ink
        if (photo != null || ink == null) return Rect(0f, 0f, width.toFloat(), height.toFloat())
        val top = start(screenful)
        val needed = ink.bottom + MARGIN * width - top
        val high = if (needed < screenful) screenful else minOf(needed, 2f * width)
        return Rect(0f, top, width.toFloat(), minOf(top + high, height.toFloat()))
    }

    fun encode(): JSONObject {
        val data = JSONObject()
        rest?.keys()?.forEach { data.put(it, rest.get(it)) }
        data.put("version", 1).put("width", width).put("height", height)
        data.put("background", grid.key)
        data.put("strokes", JSONArray(strokes.map { it.encode() }))
        if (photo != null) data.put("photoAttachmentId", photo)
        return data
    }

    /** Whether [other] shows the same, whatever an older server left out of the strokes. */
    fun isLike(other: DrawingPage) =
        grid == other.grid &&
            photo == other.photo &&
            strokes.size == other.strokes.size &&
            strokes.zip(other.strokes).all { (one, two) -> one.isLike(two) }

    companion object {
        /** Keep prints a line at every so many pixels of the screen that a page was made on. */
        private const val GRID_PIXELS = 35
        private const val STEP = "step"

        /**
         * The widest pages that come from a phone held upright, and from one held sideways. Wider
         * ones were made in a browser, or by an earlier version of this app.
         */
        private const val UPRIGHT_WIDTH_MAX = 600
        private const val PHONE_WIDTH_MAX = 1000

        /** The room below the ink, in screenfuls, and the longest page, in widths. */
        private const val ROOM_BELOW = .8f
        private const val LONGEST = 10

        /** The room around the ink where a part of the page is cut out, in widths. */
        private const val MARGIN = .1f

        private val known =
            setOf("version", "width", "height", "background", "strokes", "photoAttachmentId")

        fun decode(data: JSONObject): DrawingPage {
            val rest = JSONObject()
            for (name in data.keys()) if (name !in known) rest.put(name, data.get(name))
            return DrawingPage(
                data.getInt("width"),
                data.getInt("height"),
                data
                    .rows("strokes")
                    .filter { it.getJSONArray("points").length() >= 2 }
                    .map(InkStroke::decode),
                Grid.entries.find { it.key == data.optString("background") } ?: Grid.None,
                data.photo,
                rest.takeIf { it.length() > 0 },
            )
        }

        /**
         * A page of this size, made on a screen where it is [pixels] wide. It may be a [photo],
         * which is then an attachment.
         */
        fun new(width: Int, height: Int, pixels: Int, photo: String? = null): DrawingPage {
            val wide = maxOf(PAGE_SIDE_MIN, width)
            val step = obj(STEP to wide.toDouble() * GRID_PIXELS / pixels)
            return DrawingPage(wide, maxOf(PAGE_SIDE_MIN, height), photo = photo, rest = step)
        }

        fun room(strokes: List<InkStroke>) =
            strokes.fold(null as Rect?) { room, stroke -> stroke.bounds.and(room) }
    }
}
