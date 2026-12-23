package dev.openkeep.android

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.view.View
import android.webkit.MimeTypeMap
import androidx.annotation.StringRes
import androidx.core.content.FileProvider
import java.io.File
import org.json.JSONObject

private const val DAY = 24 * 60 * 60 * 1000L

/**
 * Asks which app gets [note] and hands it over the way Keep does: the title as the subject, the
 * text, and its pictures and recordings, also those still on their way to the server.
 */
internal fun Account.sending(context: Context, note: JSONObject): Intent {
    val media = note.rows("attachments").filter { file(it).exists() }
    val types = media.map { it.optString("mime").substringBefore('/') }.toSet()
    val files = media.map { sharedCopy(context, file(it), it.optString("mime")) }
    val intent =
        when (files.size) {
            0 -> Intent(Intent.ACTION_SEND).setType("text/plain")
            1 -> Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, files.single())
            else ->
                Intent(Intent.ACTION_SEND_MULTIPLE)
                    .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(files))
        }
    if (files.isNotEmpty())
        intent.type =
            when {
                "image" in types -> "image/*"
                types == setOf("audio") -> "audio/*"
                else -> "*/*"
            }
    val title = note.optString("title")
    if (title.isNotEmpty()) intent.putExtra(Intent.EXTRA_SUBJECT, title)
    val text = note.sentText(setting("moveCheckedToBottom"))
    if (text.isNotEmpty()) intent.putExtra(Intent.EXTRA_TEXT, text)
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
    return Intent.createChooser(intent, context.getString(R.string.send_note))
}

/** The note as plain text: its body, then a line with a box for each item, a tab per level. */
internal fun JSONObject.sentText(checkedLast: Boolean) = buildString {
    val body = decodeBody(optString("bodyHtml")).toString()
    if (body.isNotBlank()) append(body)
    val items = rows("items")
    if (items.isNotEmpty() && isNotEmpty() && !endsWith('\n')) append('\n')
    for (item in if (checkedLast) items.sortedBy { it.optBoolean("checked") } else items) {
        repeat(item.optInt("indent")) { append('\t') }
        append(if (item.optBoolean("checked")) "[X] " else "[ ] ")
        append(item.optString("text")).append('\n')
    }
}

/** Has the finger on this view take the picture at [uri] along, also to another app. */
internal fun View.drag(uri: Uri, mime: String) {
    val clip = ClipData(context.getString(R.string.image), arrayOf(mime), ClipData.Item(uri))
    val everywhere = View.DRAG_FLAG_GLOBAL or View.DRAG_FLAG_GLOBAL_URI_READ
    // The view tells this app that it is a picture of its own.
    startDragAndDrop(clip, View.DragShadowBuilder(this), this, everywhere)
}

/** Puts the picture at [uri] on the clipboard. Answers whether the system says so itself. */
internal fun Context.clip(uri: Uri, mime: String): Boolean {
    val clip = ClipData("", arrayOf(mime), ClipData.Item(uri))
    getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    return Build.VERSION.SDK_INT >= 33
}

/** Asks which app gets the picture at [uri]. */
internal fun Context.sendPicture(uri: Uri, @StringRes title: Int) {
    val send =
        Intent(Intent.ACTION_SEND)
            .setType("image/*")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
    startActivity(Intent.createChooser(send, getString(title)))
}

/** A copy of [file] that another app may read, named after its type. Older ones go. */
internal fun sharedCopy(context: Context, file: File, mime: String): Uri {
    val shelf = File(context.cacheDir, "shared-images").apply { mkdirs() }
    val old = System.currentTimeMillis() - DAY
    shelf.listFiles()?.filter { it.lastModified() < old }?.forEach { it.delete() }
    val ending = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "bin"
    val copy = file.copyTo(File.createTempFile("note-", ".$ending", shelf), overwrite = true)
    return context.share(copy)
}

/** What another app gets to see one of this app's files by. */
internal fun Context.share(file: File): Uri =
    FileProvider.getUriForFile(this, "$packageName.files", file)
