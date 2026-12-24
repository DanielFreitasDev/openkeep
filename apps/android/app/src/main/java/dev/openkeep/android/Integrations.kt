package dev.openkeep.android

import android.app.*
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.*
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.widget.RemoteViews
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.work.*

/** Has the app begin a new note. */
internal const val CREATE = "dev.openkeep.NEW"
private const val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

private fun capture(c: Context, kind: String) =
    Intent(c, MainActivity::class.java).setAction(CREATE).putExtra("kind", kind)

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
                .setIntent(capture(c, kind))
                .build()
        }
}

/** What kind of note to begin. */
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

/**
 * Opens the app at the note [id], one of the [account] with that key or else of the one in use. It
 * may begin by asking when to [remind] of it.
 */
internal fun noteIntent(
    c: Context,
    id: String,
    account: String? = null,
    remind: Boolean = false,
): Intent {
    val place = "openkeep://note/$id".toUri().buildUpon()
    if (account != null) place.appendQueryParameter("account", account)
    if (remind) place.appendQueryParameter("remind", "true")
    return Intent(c, MainActivity::class.java)
        .setAction(Intent.ACTION_VIEW)
        .setData(place.build())
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
}

private fun openNote(c: Context, id: String): PendingIntent =
    PendingIntent.getActivity(c, 0, noteIntent(c, id), flags)

class NotesWidget : AppWidgetProvider() {
    override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) =
        render(c, manager, ids)

    override fun onDeleted(c: Context, ids: IntArray) {
        Account.prefs(c).edit { for (id in ids) remove("widget-$id") }
    }

    companion object {
        fun refresh(c: Context) {
            val manager = AppWidgetManager.getInstance(c)
            render(c, manager, manager.getAppWidgetIds(ComponentName(c, NotesWidget::class.java)))
        }

        private fun render(c: Context, manager: AppWidgetManager, ids: IntArray) {
            if (ids.isEmpty()) return
            val account = Account.restore(c)
            val notes =
                account?.db?.notes().orEmpty().filter {
                    !it.optBoolean("locked") && it.isNull("trashedAt") && !it.optBoolean("purge")
                }
            for (id in ids) {
                val root = RemoteViews(c.packageName, R.layout.widget)
                root.setOnClickPendingIntent(
                    R.id.brand,
                    PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), flags),
                )
                listOf(R.id.new_note to "text", R.id.new_list to "list", R.id.new_draw to "draw")
                    .forEach { (view, kind) ->
                        root.setOnClickPendingIntent(
                            view,
                            PendingIntent.getActivity(c, view, capture(c, kind), flags),
                        )
                    }
                val settings =
                    Intent(c, MainActivity::class.java)
                        .setAction("dev.openkeep.WIDGET")
                        .putExtra("widget", id)
                root.setOnClickPendingIntent(
                    R.id.choose,
                    PendingIntent.getActivity(c, id, settings, flags),
                )
                root.removeAllViews(R.id.rows)
                val pinned = Account.prefs(c).getString("widget-$id", null)
                val entries =
                    if (pinned != null) notes.filter { "${account?.key}/${it.id}" == pinned }
                    else
                        notes
                            .filterNot { it.optBoolean("archived") || it.optBoolean("isTemplate") }
                            .sortedBy { it.optString("position") }
                            .sortedByDescending { it.optBoolean("pinned") }
                            .take(5)
                entries.forEach { n ->
                    val row = RemoteViews(c.packageName, R.layout.widget_row)
                    val lines =
                        listOf(n.optString("title"), n.plain()) +
                            n.rows("items").map {
                                (if (it.optBoolean("checked")) "☑ " else "☐ ") +
                                    it.optString("text")
                            }
                    row.setTextViewText(
                        R.id.body,
                        lines.filter { it.isNotBlank() }.joinToString("\n").take(600),
                    )
                    row.setInt(R.id.body, "setMaxLines", if (pinned == null) 3 else 14)
                    row.setOnClickPendingIntent(R.id.body, openNote(c, n.id))
                    root.addView(R.id.rows, row)
                }
                manager.updateAppWidget(id, root)
            }
        }
    }
}
