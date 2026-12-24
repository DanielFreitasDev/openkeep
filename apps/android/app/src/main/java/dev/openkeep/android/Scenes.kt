package dev.openkeep.android

import android.content.Context
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.graphics.drawable.DrawableWrapper
import android.view.View
import androidx.annotation.DrawableRes
import androidx.core.graphics.withSave

/** The width and the height of a scene, in the units of its file. */
private const val CANVAS = 400f

/** A scene and the part of it that a sample shows, a square of [size] units. */
private class Scene(@DrawableRes val picture: Int, left: Float, top: Float, size: Float) {
    val part = RectF(left, top, left + size, top + size)
}

/**
 * What OpenKeep draws for the backgrounds of Keep. Their themes are Keep's, the art is OpenKeep's
 * own. The colors are in scenes.xml, by day and by night, and the note's own shows in between.
 */
private val scenes =
    mapOf(
        "groceries" to Scene(R.drawable.scene_groceries, 226f, 160f, 168f),
        "food" to Scene(R.drawable.scene_food, 216f, 206f, 176f),
        "music" to Scene(R.drawable.scene_music, 208f, 206f, 190f),
        "travel" to Scene(R.drawable.scene_travel, 216f, 112f, 184f),
        "recipes" to Scene(R.drawable.scene_recipes, 214f, 190f, 186f),
        "notes" to Scene(R.drawable.scene_notes, 216f, 190f, 184f),
        "places" to Scene(R.drawable.scene_places, 228f, 134f, 172f),
        "video" to Scene(R.drawable.scene_video, 222f, 198f, 178f),
        "celebration" to Scene(R.drawable.scene_celebration, 196f, 170f, 186f),
    )

/** The picture for a background, or null for none. */
@DrawableRes internal fun scenePicture(name: String): Int? = scenes[name]?.picture

/** The scene of this name behind a whole note, or null for none. */
internal fun Context.scene(name: String): Drawable? =
    scenes[name]?.let { SceneDrawable(getDrawable(it.picture)!!, RectF(0f, 0f, CANVAS, CANVAS)) }

/** What stands for the scene of this name in a small round, or null for none. */
internal fun Context.sceneSample(name: String): Drawable? =
    scenes[name]?.let { SceneDrawable(getDrawable(it.picture)!!, it.part) }

/**
 * Covers its bounds with a [part] of a scene. What is too much is lost at the start and at the top,
 * as in Keep, and all of it is mirrored where one reads from the right.
 */
private class SceneDrawable(scene: Drawable, private val part: RectF) : DrawableWrapper(scene) {
    private val place = Matrix()

    init {
        scene.setBounds(0, 0, scene.intrinsicWidth, scene.intrinsicHeight)
    }

    override fun onBoundsChange(bounds: Rect) = fit()

    override fun onLayoutDirectionChanged(layoutDirection: Int): Boolean {
        fit()
        return true
    }

    private fun fit() {
        val width = bounds.width().toFloat()
        val height = bounds.height().toFloat()
        val scale = maxOf(width / part.width(), height / part.height())
        val scene = drawable!!.bounds
        place.setScale(CANVAS / scene.width() * scale, CANVAS / scene.height() * scale)
        place.postTranslate(width - part.right * scale, height - part.bottom * scale)
        if (layoutDirection == View.LAYOUT_DIRECTION_RTL)
            place.postScale(-1f, 1f, width / 2, height / 2)
        place.postTranslate(bounds.left.toFloat(), bounds.top.toFloat())
    }

    override fun draw(canvas: Canvas) =
        canvas.withSave {
            clipRect(bounds)
            concat(place)
            super.draw(this)
        }

    // It has the size that it is given, not the one of its file.
    override fun getIntrinsicWidth() = -1

    override fun getIntrinsicHeight() = -1
}
