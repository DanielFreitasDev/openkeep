package dev.openkeep.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.BlurMaskFilter.Blur
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.util.AttributeSet
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.ImageView
import android.widget.ViewSwitcher
import androidx.annotation.ColorInt
import androidx.annotation.DrawableRes
import androidx.annotation.LayoutRes
import androidx.appcompat.content.res.AppCompatResources
import androidx.appcompat.widget.AppCompatImageView
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.toDrawable
import androidx.core.view.ViewCompat
import androidx.core.view.children
import androidx.core.view.isVisible
import com.bumptech.glide.Glide
import com.bumptech.glide.load.DataSource
import com.bumptech.glide.load.MultiTransformation
import com.bumptech.glide.load.engine.GlideException
import com.bumptech.glide.load.resource.bitmap.BitmapTransitionOptions
import com.bumptech.glide.load.resource.bitmap.CenterCrop
import com.bumptech.glide.load.resource.bitmap.RoundedCorners
import com.bumptech.glide.request.RequestListener
import com.bumptech.glide.request.target.Target
import com.bumptech.glide.signature.ObjectKey
import java.io.File
import org.json.JSONObject

/** The width of a picture over its height, or 1 while nobody knows them. */
internal val JSONObject.ratio: Double
    get() {
        val width = optInt("width")
        val height = optInt("height")
        return if (width > 0 && height > 0) width.toDouble() / height else 1.0
    }

internal fun JSONObject.picture(file: File) = Picture(id, file, ratio, optBoolean("pending"))

/** What fills the place of a picture that is not on this device yet. */
@ColorInt internal fun blankPicture(dark: Boolean) = (if (dark) 0xff3c4043 else 0xffe8eaed).toInt()

/** A picture of a note. It [waits] while the server has yet to get it. */
internal class Picture(val id: String, val file: File, val ratio: Double, val waits: Boolean)

/**
 * The place of one picture, which fades in. What follows it in the same place, a new version or one
 * for another size, is read out of sight and takes over at once.
 */
internal class PictureView(context: Context, attrs: AttributeSet?) : ViewSwitcher(context, attrs) {
    private data class Look(
        val id: String,
        val version: Pair<Long, Long>,
        val corners: Int,
        val width: Int = 0,
        val height: Int = 0,
    ) {
        val isThere
            get() = version.first > 0
    }

    private var file: File? = null
    private var blank = Color.TRANSPARENT
    private var wanted: Look? = null
    private var shown: Look? = null
    private val load = Runnable { load() }

    init {
        repeat(2) { addView(AppCompatImageView(context), MATCH_PARENT, MATCH_PARENT) }
    }

    /** Shows [picture] with corners of so many pixels, or [blank] until its file is there. */
    fun show(picture: Picture, @ColorInt blank: Int, corners: Int = 0) {
        file = picture.file
        this.blank = blank
        // The file may only arrive with a later sync. Under another name it is still the same.
        val version = picture.file.length() to picture.file.lastModified()
        wanted = Look(picture.id, version, corners)
        later()
    }

    private fun later() {
        removeCallbacks(load)
        post(load)
    }

    private fun load() {
        val next = wanted?.copy(width = width, height = height) ?: return
        val before = shown
        // Once it has a place, the layout asks again.
        if (next == before || isLayoutRequested || width == 0 || height == 0) return
        shown = next
        val library = Glide.with(context.applicationContext)
        val current = currentView as ImageView
        val hidden = nextView as ImageView
        val follows = before != null && before.isThere && before.id == next.id
        library.clear(hidden)
        if (!follows) {
            library.clear(current)
            current.setImageDrawable(
                GradientDrawable().apply {
                    setColor(blank)
                    cornerRadius = next.corners.toFloat()
                }
            )
        }
        if (!next.isThere) return
        val crop = CenterCrop()
        val request =
            library
                .asBitmap()
                .load(file)
                .signature(ObjectKey(next.version))
                .transform(
                    if (next.corners == 0) crop
                    else MultiTransformation(crop, RoundedCorners(next.corners))
                )
        if (!follows) {
            request.transition(BitmapTransitionOptions.withCrossFade()).into(current)
            return
        }
        // It takes a size only while it is a part of the layout.
        hidden.visibility = INVISIBLE
        request
            .addListener(
                object : RequestListener<Bitmap> {
                    override fun onLoadFailed(
                        error: GlideException?,
                        model: Any?,
                        target: Target<Bitmap>,
                        isFirst: Boolean,
                    ) = false

                    override fun onResourceReady(
                        picture: Bitmap,
                        model: Any,
                        target: Target<Bitmap>?,
                        source: DataSource,
                        isFirst: Boolean,
                    ): Boolean {
                        showNext()
                        library.clear(current)
                        return false
                    }
                }
            )
            .into(hidden)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        later()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        later()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        removeCallbacks(load)
        shown = null
        children.forEach { Glide.with(context.applicationContext).clear(it) }
    }
}

/** Pictures as wide as the view together: rows of three under a first row with the remainder. */
internal abstract class PictureRows(
    context: Context,
    attrs: AttributeSet?,
    @LayoutRes private val layout: Int,
) : ViewGroup(context, attrs) {
    private val gap = context.pixels(4f)
    private val syncing by lazy { context.shaded(R.drawable.editor_image_sync) }
    private val sent by lazy { context.shaded(R.drawable.editor_image_sent) }

    /** The width of each picture over its height. */
    private var ratios = emptyList<Double>()

    /** Shows [pictures] with corners of so many pixels, and answers the view of each. */
    protected fun show(pictures: List<Picture>, @ColorInt blank: Int, corners: Int): List<View> {
        val next = pictures.map { it.ratio }
        if (next != ratios) requestLayout()
        ratios = next
        while (childCount > next.size) removeViewAt(childCount - 1)
        while (childCount < next.size) LayoutInflater.from(context).inflate(layout, this)
        children.zip(pictures.asSequence()).forEach { (view, picture) ->
            view.findViewById<PictureView>(R.id.picture).show(picture, blank, corners)
            showState(view.findViewById(R.id.picture_state), picture.waits)
        }
        return children.toList()
    }

    /** Tells that a picture is on its way. Once it is there, a cloud says so and fades. */
    private fun showState(icon: ImageView, waits: Boolean) {
        if (waits) {
            icon.animate().cancel()
            icon.alpha = 1f
            icon.setImageDrawable(syncing)
            icon.isVisible = true
        } else if (icon.isVisible && icon.drawable === syncing) {
            icon.setImageDrawable(sent)
            icon.animate().alpha(0f).setDuration(1000).withEndAction { icon.isVisible = false }
        }
    }

    /** Gives every picture its place in [width] and returns the height they take. */
    private inline fun arrange(width: Int, place: (View, Int, Int, Int, Int) -> Unit): Int {
        var first = 0
        var top = 0
        while (first < ratios.size) {
            val row = ratios.drop(first).take(if (first == 0) (ratios.size - 1) % 3 + 1 else 3)
            val height = ((width - (row.size - 1) * gap) / row.sum()).toInt()
            var left = 0
            row.forEachIndexed { index, ratio ->
                val right = if (index == row.lastIndex) width else left + (height * ratio).toInt()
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
            arrange(width - paddingLeft - paddingRight) { view, left, top, right, bottom ->
                view.measure(
                    MeasureSpec.makeMeasureSpec(right - left, MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(bottom - top, MeasureSpec.EXACTLY),
                )
            }
        setMeasuredDimension(width, height)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        val x = paddingLeft
        arrange(right - left - x - paddingRight) { view, l, t, r, b ->
            view.layout(x + l, t, x + r, b)
        }
    }
}

/** The pictures of a card, up to six of them. */
internal class CardImages(context: Context, attrs: AttributeSet?) :
    PictureRows(context, attrs, R.layout.card_image) {
    fun show(pictures: List<Picture>, @ColorInt blank: Int) {
        isVisible = pictures.isNotEmpty()
        show(pictures, blank, 0)
    }
}

/** The pictures of an open note, which open when they are touched. */
internal class EditorImages(context: Context, attrs: AttributeSet? = null) :
    PictureRows(context, attrs, R.layout.editor_image) {
    fun show(images: List<JSONObject>, media: EditorMedia, reading: String?, @ColorInt blank: Int) {
        val corners = context.pixels(if (images.size == 1) 24f else 8f)
        val pictures = images.map { it.picture(media.file(it)) }
        show(pictures, blank, corners).zip(images) { view, image ->
            view.findViewById<View>(R.id.editor_image_touch).run {
                val drawn = image.optString("kind") == "drawing"
                contentDescription =
                    context.getString(if (drawn) R.string.ed_draw else R.string.image)
                val waits = image.optBoolean("pending")
                val state = if (waits) context.getString(R.string.ed_pending) else null
                ViewCompat.setStateDescription(this, state)
                setOnClickListener {
                    Typing.stop(this)
                    rootView.findFocus()?.clearFocus()
                    postDelayed({ media.view(image) }, 50)
                }
                setOnLongClickListener {
                    media.drag(view, image)
                    true
                }
            }
            view.findViewById<View>(R.id.editor_image_busy).isVisible = image.id == reading
        }
    }
}

/** A white icon that stands out from any picture by the shadow it casts, 24 dp wide with it. */
private fun Context.shaded(@DrawableRes icon: Int): Drawable {
    val glyph = checkNotNull(AppCompatResources.getDrawable(this, icon))
    val picture = createBitmap(pixels(24f), pixels(24f))
    val edge = pixels(2f)
    glyph.setBounds(edge, edge, picture.width - edge, picture.height - edge)
    val canvas = Canvas(picture)
    glyph.draw(canvas)
    val offset = IntArray(2)
    val blur = Paint().apply { maskFilter = BlurMaskFilter(pixels(2f).toFloat(), Blur.NORMAL) }
    val shadow = picture.extractAlpha(blur, offset)
    picture.eraseColor(Color.TRANSPARENT)
    val shade = Paint().apply { alpha = 110 }
    canvas.drawBitmap(shadow, offset[0].toFloat(), offset[1] + pixels(1f).toFloat(), shade)
    glyph.draw(canvas)
    return picture.toDrawable(resources)
}
