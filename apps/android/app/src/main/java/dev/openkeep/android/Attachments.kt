package dev.openkeep.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.util.Size
import androidx.annotation.StringRes
import androidx.annotation.WorkerThread
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.IOException
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONObject

/** The most a note may hold of pictures, recordings and files together. */
internal const val MEDIA_MAX = 25

/** A change that takes an attachment away. The others bring one, or draw one again. */
internal const val REMOVED = "removed"

/** Counts the attachments that were added, drawn again or taken away on this device. */
internal val mediaChanges = MutableStateFlow(0)

/** The kinds of attachments that show as pictures. */
internal val pictureKinds = setOf("image", "drawing")

internal val JSONObject.isPicture
    get() = optString("kind") in pictureKinds

/** The photo that a drawing was made on. */
internal val JSONObject.photo: String?
    get() = if (isNull("photoAttachmentId")) null else getString("photoAttachmentId")

/** What becomes of an upload, by the last part of the path it goes to. */
private val uploadKinds =
    mapOf("attachments" to "image", "drawings" to "drawing", "files" to "file", "audio" to "audio")

/** The attachment that this upload is going to be. */
internal fun JSONObject.entry() =
    obj(
        "id" to id,
        "kind" to uploadKinds.getValue(getString("kind")),
        "mime" to getString("mime"),
        "width" to optInt("width"),
        "height" to optInt("height"),
        "filename" to optString("name"),
        "photoAttachmentId" to photo,
        "updatedAt" to optString("at"),
        "pending" to true,
    )

/**
 * The attachments of a note as they will be once the server, which has [stored] some, hears of the
 * changes that are [waiting] here. The latest come first, like in Keep. A drawing on a photo stands
 * for both, in the place of the photo.
 */
internal fun attachments(stored: List<JSONObject>, waiting: List<JSONObject>): List<JSONObject> {
    val all = stored.sortedBy { it.optString("createdAt") }.toMutableList()
    for (change in waiting) {
        val at = all.indexOfFirst { it.id == change.optString("replace") }
        when {
            change.getString("kind") == REMOVED -> if (at >= 0) all.removeAt(at)
            at >= 0 ->
                all[at] =
                    all[at].cloneNote().apply {
                        put("file", change.id).put("pending", true)
                        put("updatedAt", change.optString("at"))
                        for (side in listOf("width", "height")) if (change.has(side))
                            put(side, change.getInt(side))
                    }
            !change.has("replace") -> all.add(change.entry())
        }
    }
    val places = all.withIndex().associate { (place, entry) -> entry.id to place }
    val photos = all.mapNotNull { it.photo }.toSet()
    return all.filterNot { it.id in photos }
        .sortedByDescending { places[it.photo] ?: places.getValue(it.id) }
        .map { entry ->
            // What the server reads in the photo is also in the drawing, which it does not read.
            val photo = all.find { it.id == entry.photo && it.reading != null }
            if (photo == null || entry.reading != null) entry
            else
                entry.cloneNote().apply {
                    for (key in listOf("text", "textStatus")) put(key, photo.opt(key))
                }
        }
}

/**
 * Whether this attachment of a note is the drawing that was [kept], in that version and no longer
 * in the one from [before]. By now the server can have it and have given it a time of its own.
 */
internal fun JSONObject.shows(kept: JSONObject, before: String?): Boolean {
    val version = optString("updatedAt")
    val sent = !optBoolean("pending") && version != before
    return id == kept.id && (sent || version == kept.optString("updatedAt"))
}

/** A picture is larger than [most], in the unit that the text [reason] names. */
internal class PictureTooLarge(@param:StringRes val reason: Int, val most: Int) : IOException()

/** A million as the limits count it, there as well as on the server. */
private const val MEGA = 1024L * 1024

/** The types of pictures that every client and the server can show. */
private val commonTypes = setOf("image/jpeg", "image/png", "image/gif", "image/webp")

/** Puts the picture at [uri] into [file] as one of the common types, and answers which. */
@WorkerThread
internal fun Context.copyPicture(uri: Uri, file: File): String {
    fun open() = contentResolver.openInputStream(uri) ?: throw IOException()
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open().use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IOException()
    if (bounds.outWidth.toLong() * bounds.outHeight >= 25 * MEGA)
        throw PictureTooLarge(R.string.ed_too_many_pixels, 25)
    val common = bounds.outMimeType in commonTypes
    if (common) open().use { input -> file.outputStream().use { input.copyTo(it) } }
    else {
        val picture =
            if (Build.VERSION.SDK_INT >= 28)
                ImageDecoder.decodeBitmap(ImageDecoder.createSource(contentResolver, uri)) {
                    decoder,
                    _,
                    _ ->
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                }
            else open().use(BitmapFactory::decodeStream) ?: throw IOException()
        file.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 95, it) }
        picture.recycle()
    }
    if (file.length() >= 10 * MEGA) throw PictureTooLarge(R.string.ed_too_large, 10)
    return if (common) bounds.outMimeType else "image/jpeg"
}

/** How the pixels of a photo have to be turned to show it the right way up. */
private fun orientation(file: File) =
    try {
        ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)
    } catch (_: IOException) {
        ExifInterface.ORIENTATION_NORMAL
    }

/** How large the picture in [file] shows, which a photo may tell apart from its pixels. */
@WorkerThread
internal fun pictureSize(file: File): Size {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    return if (orientation(file) >= ExifInterface.ORIENTATION_TRANSPOSE)
        Size(bounds.outHeight, bounds.outWidth)
    else Size(bounds.outWidth, bounds.outHeight)
}

/** How much wider than high the picture at [uri] shows; as wide as high if nobody can tell. */
@WorkerThread
internal fun Context.pictureRatio(uri: Uri): Double =
    try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        val turn =
            contentResolver.openInputStream(uri)?.use {
                ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 0)
            } ?: 0
        val ratio = bounds.outWidth.toDouble() / bounds.outHeight
        when {
            bounds.outWidth <= 0 || bounds.outHeight <= 0 -> 1.0
            turn >= ExifInterface.ORIENTATION_TRANSPOSE -> 1 / ratio
            else -> ratio
        }
    } catch (_: Exception) {
        // Another app hands out the picture, and may throw whatever it likes.
        1.0
    }

/** The picture in [file] the right way up, in no more pixels than a square of [side] calls for. */
@WorkerThread
internal fun readPicture(file: File, side: Int): Bitmap? {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    options.inSampleSize = maxOf(options.outWidth, options.outHeight) / side
    options.inJustDecodeBounds = false
    val picture = BitmapFactory.decodeFile(file.path, options) ?: return null
    val turn = orientation(file)
    if (turn <= ExifInterface.ORIENTATION_NORMAL) return picture
    val upright = Matrix()
    if (turn in listOf(2, 4, 5, 7)) upright.postScale(-1f, 1f)
    when (turn) {
        3,
        4 -> upright.postRotate(180f)
        5,
        8 -> upright.postRotate(270f)
        6,
        7 -> upright.postRotate(90f)
    }
    return Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, upright, true)
}

/** How far a server that can read has come with a picture; null for one that nobody reads. */
internal enum class Reading {
    Pending,
    Done,
    Failed,
}

internal val JSONObject.reading
    get() =
        when (if (isNull("textStatus")) null else getString("textStatus")) {
            "pending" -> Reading.Pending
            "done" -> Reading.Done
            "failed" -> Reading.Failed
            else -> null
        }

/** Why the words in [picture] cannot be had, not even a little later. Null when they can. */
@StringRes
internal fun Context.unreadable(picture: JSONObject?): Int? =
    when (picture?.reading) {
        Reading.Pending -> if (isOnline) null else R.string.photo_offline
        Reading.Done -> if (picture.words.isEmpty()) R.string.ed_no_text else null
        Reading.Failed -> R.string.photo_unread
        null -> R.string.ed_no_text
    }

private val Context.isOnline: Boolean
    get() {
        val network = getSystemService(ConnectivityManager::class.java)
        return network
            .getNetworkCapabilities(network.activeNetwork)
            ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }

/** The words in a picture, as far as they are known. */
internal val JSONObject.words
    get() = if (isNull("text")) "" else getString("text").trim()
