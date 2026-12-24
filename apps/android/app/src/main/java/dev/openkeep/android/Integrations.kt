package dev.openkeep.android

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import androidx.core.net.toUri

/** Has the app begin a new note. */
internal const val CREATE = "dev.openkeep.NEW"

/** An address in the app, of the [account] with that key or else of the one in use. */
private fun address(place: String, account: String?, more: Uri.Builder.() -> Unit = {}): Uri {
    val address = "openkeep://$place".toUri().buildUpon()
    if (account != null) address.appendQueryParameter("account", account)
    return address.apply(more).build()
}

internal fun noteAddress(id: String, account: String?) = address("note/$id", account)

internal fun boardAddress(account: String?) = address("notes", account)

/** What kind of note to begin. What the app put on home screens before 1.64 has it in an extra. */
internal val Intent.kind
    get() = data?.lastPathSegment ?: getStringExtra("kind") ?: "text"

/**
 * Whether it opens the app for one note, be it a new one, and not for the board. Where to take a
 * picture from is a question asked over the board.
 */
internal val Intent.isForNote
    get() =
        action == CREATE && kind != "image" ||
            action == Intent.ACTION_VIEW && data?.lastPathSegment != null

/** The label that a new note at this address gets, if any. */
internal val Uri.label
    get() = getQueryParameter("label")

private fun opening(c: Context, action: String, address: Uri) =
    Intent(c, MainActivity::class.java)
        .setAction(action)
        .setData(address)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)

/** Opens the app at the note [id]. It may begin by asking when to [remind] of it. */
internal fun noteIntent(
    c: Context,
    id: String,
    account: String? = null,
    remind: Boolean = false,
): Intent {
    val place = address("note/$id", account) { if (remind) appendQueryParameter("remind", "true") }
    return opening(c, Intent.ACTION_VIEW, place)
}

/** Opens the app at the board. */
internal fun boardIntent(c: Context, account: String) =
    opening(c, Intent.ACTION_VIEW, boardAddress(account))

/** Opens the app with a new note of a [kind], which may get a [label] from the start. */
internal fun newNoteIntent(
    c: Context,
    kind: String,
    account: String? = null,
    label: String? = null,
): Intent {
    val place =
        address("new/$kind", account) { if (label != null) appendQueryParameter("label", label) }
    return opening(c, CREATE, place)
}

/** Asks what kind of note to make, which then goes to that account and may get a [label]. */
internal fun addNoteIntent(c: Context, account: String, label: String? = null) =
    Intent(c, AddNote::class.java)
        .setData(
            address("add", account) { if (label != null) appendQueryParameter("label", label) }
        )
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)

fun shortcuts(c: Context) {
    val manager = c.getSystemService(ShortcutManager::class.java)
    if (manager.isRateLimitingActive) return
    val types =
        mapOf(
            "text" to R.string.text,
            "list" to R.string.checklist,
            "audio" to R.string.audio,
            "camera" to R.string.image,
        )
    manager.dynamicShortcuts =
        types.entries.take(manager.maxShortcutCountPerActivity).map { (kind, label) ->
            ShortcutInfo.Builder(c, kind)
                .setShortLabel(c.getString(label))
                .setIcon(Icon.createWithResource(c, R.drawable.notebook))
                .setIntent(newNoteIntent(c, kind))
                .build()
        }
}
