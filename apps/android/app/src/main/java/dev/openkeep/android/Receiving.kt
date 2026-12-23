package dev.openkeep.android

import android.app.Activity
import android.content.ClipDescription
import android.content.Context
import android.content.ContextWrapper
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.view.DragEvent
import android.view.View
import android.widget.EditText
import androidx.core.view.ContentInfoCompat
import androidx.core.view.ViewCompat

/** What a note takes besides text. */
private const val PICTURES = "image/*"

/** The activity that this is a context for the views of. */
private tailrec fun Context.activity(): Activity? =
    this as? Activity ?: (this as? ContextWrapper)?.baseContext?.activity()

/** Whether there is a picture at [uri], according to the app that has it. */
private fun Context.hasPicture(uri: Uri?): Boolean {
    if (uri == null) return false
    // Any app may stand behind it, and fail.
    val type = runCatching { contentResolver.getType(uri) }.getOrNull() ?: return false
    return ClipDescription.compareMimeTypes(type, PICTURES)
}

/**
 * Hands [take] the pictures that are pasted into this field or that come from the keyboard. What
 * comes besides them goes in as plain text.
 */
internal fun EditText.receivePictures(take: (ContentInfoCompat) -> Unit) =
    ViewCompat.setOnReceiveContentListener(this, arrayOf(PICTURES)) { _, content ->
        val parts = content.partition { context.hasPicture(it.uri) }
        parts.first?.let(take)
        parts.second?.let {
            ContentInfoCompat.Builder(it)
                .setFlags(ContentInfoCompat.FLAG_CONVERT_TO_PLAIN_TEXT)
                .build()
        }
    }

/** Lies in blue over a [view] that takes what is being dragged, darker once that is above it. */
private class DropLight(private val view: View) {
    private val color = ColorDrawable()

    fun show(event: DragEvent, suits: (ClipDescription) -> Boolean) {
        when (event.action) {
            DragEvent.ACTION_DRAG_STARTED -> {
                if (!suits(event.clipDescription)) return
                color.color = view.context.getColor(R.color.drop_near)
                view.foreground = color
            }
            DragEvent.ACTION_DRAG_ENTERED -> color.color = view.context.getColor(R.color.drop_here)
            DragEvent.ACTION_DRAG_EXITED -> color.color = view.context.getColor(R.color.drop_near)
            DragEvent.ACTION_DRAG_ENDED -> view.foreground = null
        }
    }
}

/**
 * Hands [take] the pictures that are dragged onto this view from another app while the note is
 * [open] to changes, and null if that app lets nobody read them.
 */
internal fun View.receiveDrops(open: () -> Boolean, take: (ContentInfoCompat?) -> Unit) {
    val light = DropLight(this)
    setOnDragListener { _, event ->
        val kind = event.clipDescription
        when {
            kind != null && !kind.hasMimeType(PICTURES) || !open() -> false
            // The note's own pictures may be let go here, and stay as they are.
            event.localState != null -> true
            else -> {
                light.show(event) { true }
                if (event.action == DragEvent.ACTION_DROP) {
                    val source = ContentInfoCompat.SOURCE_DRAG_AND_DROP
                    val all = ContentInfoCompat.Builder(event.clipData, source).build()
                    val allowed = context.activity()?.requestDragAndDropPermissions(event) != null
                    take(if (allowed) all.partition { context.hasPicture(it.uri) }.first else null)
                }
                event.action == DragEvent.ACTION_DRAG_STARTED
            }
        }
    }
}

/**
 * Hands [make] the text and the pictures that are dragged onto this view from another app while it
 * is [open] to them. There may be neither.
 */
internal fun View.receiveNotes(open: () -> Boolean, make: (String, List<Uri>) -> Unit) {
    val light = DropLight(this)
    setOnDragListener { _, event ->
        if (event.action == DragEvent.ACTION_DRAG_STARTED && !open()) return@setOnDragListener false
        light.show(event) { it.hasMimeType("text/*") || it.hasMimeType(PICTURES) }
        if (event.action == DragEvent.ACTION_DROP) {
            // Some apps do not even tell what they have before they are asked for it.
            context.activity()?.requestDragAndDropPermissions(event)
            val items = List(event.clipData.itemCount) { event.clipData.getItemAt(it) }
            val (pictures, others) = items.partition { context.hasPicture(it.uri) }
            val text = others.mapNotNull { it.text?.ifEmpty { null } }.joinToString("\n")
            make(text, pictures.map { it.uri })
        }
        true
    }
}
