package dev.openkeep.android

import android.app.Activity
import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.os.Bundle

// What Google's services call the things that other apps ask of one that keeps notes.
private const val CREATE_LIST = "com.google.android.gms.actions.CREATE_ITEM_LIST"
private const val NAME = "com.google.android.gms.actions.extra.NAME"
private const val TEXT = "com.google.android.gms.actions.extra.TEXT"

/** What Chrome OS asks for when somebody takes the pen to begin a note. */
private const val CREATE_DRAWING = "org.chromium.arc.intent.action.CREATE_NOTE"

/**
 * Where other apps ask for a new note, for a new list or for a search. Nothing of it is ever seen:
 * it leads on to where the app does that.
 */
class RequestActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        startActivity(answer(intent))
        finish()
    }
}

/** What does as the [request] of another app says. The task is that of whoever asks. */
internal fun Context.answer(request: Intent): Intent {
    fun words(vararg names: String) =
        names.firstNotNullOfOrNull { name ->
            request.getCharSequenceExtra(name)?.takeUnless { it.isBlank() }
        }
    val title = words(Intent.EXTRA_SUBJECT, Intent.EXTRA_TITLE, NAME)
    val text = words(Intent.EXTRA_TEXT, TEXT)
    if (request.action == Intent.ACTION_SEARCH)
        return Intent(this, MainActivity::class.java)
            .setAction(Intent.ACTION_SEARCH)
            .putExtra(SearchManager.QUERY, words(SearchManager.QUERY, Intent.EXTRA_SUBJECT))
    if (title == null && text == null) {
        val kind =
            when (request.action) {
                CREATE_LIST -> "list"
                CREATE_DRAWING -> "draw"
                else -> "text"
            }
        return newNoteIntent(this, kind).setFlags(0)
    }
    // As in Keep no note is made of somebody else's words unless the owner of the notes says so.
    return Intent(this, ShareActivity::class.java)
        .setAction(Intent.ACTION_SEND)
        .setType("text/plain")
        .putExtra(Intent.EXTRA_SUBJECT, title)
        .putExtra(Intent.EXTRA_TEXT, text)
        .putExtra(Intent.EXTRA_TIME, request.getLongExtra(Intent.EXTRA_TIME, 0))
}

/** What to look for from the start, if that is what the app was opened for. */
internal val Intent.wanted: String
    get() =
        if (action != Intent.ACTION_SEARCH) ""
        else getCharSequenceExtra(SearchManager.QUERY)?.toString().orEmpty()
