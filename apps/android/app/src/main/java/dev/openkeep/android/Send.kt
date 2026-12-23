package dev.openkeep.android

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import java.io.File
import org.json.JSONObject

private const val DAY = 24 * 60 * 60 * 1000L

/**
 * Asks which app gets [note] and hands it over the way Keep does: the title as the subject, the
 * text, and its pictures and recordings, also those still on their way to the server.
 */
internal fun Account.sending(context: Context, note: JSONObject): Intent {
    val waiting = db.uploads().filter { it.optString("note") == note.id }
    val stored = note.rows("attachments")
    // A drawing over a photo stands for both, and an upload for what it replaces.
    val covered =
        stored.map { it.optString("photoAttachmentId") } + waiting.map { it.optString("replace") }
    val media =
        (stored.filterNot { it.id in covered } + waiting).filter { file(it.id).exists() }
    val types = media.map { it.optString("mime").substringBefore('/') }.toSet()
    val files = media.map { sharedCopy(context, file(it.id), it.optString("mime")) }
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

/** A copy of [file] that another app may read, named after its type. Older ones go. */
internal fun sharedCopy(context: Context, file: File, mime: String): Uri {
    val shelf = File(context.cacheDir, "shared-images").apply { mkdirs() }
    val old = System.currentTimeMillis() - DAY
    shelf.listFiles()?.filter { it.lastModified() < old }?.forEach { it.delete() }
    val ending = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "bin"
    val copy = file.copyTo(File.createTempFile("note-", ".$ending", shelf), overwrite = true)
    return FileProvider.getUriForFile(context, context.packageName + ".files", copy)
}
