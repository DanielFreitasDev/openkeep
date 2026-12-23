package dev.openkeep.android

import android.Manifest
import android.app.*
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.*
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build
import android.widget.RemoteViews
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.work.*
import java.time.Instant
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val createAction = "dev.openkeep.NEW"
private const val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

private fun capture(c: Context, kind: String) =
    Intent(c, MainActivity::class.java).setAction(createAction).putExtra("kind", kind)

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

/** Opens the app at the note [id]. */
internal fun noteIntent(c: Context, id: String): Intent =
    Intent(c, MainActivity::class.java)
        .setAction(Intent.ACTION_VIEW)
        .setData("openkeep://note/$id".toUri())

private fun openNote(c: Context, id: String): PendingIntent =
    PendingIntent.getActivity(c, 0, noteIntent(c, id), flags)

/** When the note's reminder should ring, or null when it should not. */
private fun JSONObject.alarm(): String? {
    val reminder = reminder() ?: return null
    if (optBoolean("locked") || !isNull("trashedAt") || reminder.optBoolean("done")) return null
    return reminder.due()
}

fun Account.updateAlarm(note: JSONObject) {
    val stamp = "due-" + note.id
    val due = note.alarm()
    if (memory.getString(stamp, null) == due) return
    val manager = WorkManager.getInstance(context)
    val job = "$key-$stamp"
    if (due == null) {
        manager.cancelUniqueWork(job)
        context.getSystemService(NotificationManager::class.java).cancel(note.id, 1)
    } else {
        val data = workDataOf("user" to key, "note" to note.id, "due" to due)
        val delay =
            (Instant.parse(due).toEpochMilli() - System.currentTimeMillis()).coerceAtLeast(0)
        manager.enqueueUniqueWork(
            job,
            ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<ReminderWorker>()
                .setInputData(data)
                .setInitialDelay(delay, TimeUnit.MILLISECONDS)
                .build(),
        )
    }
    memory.edit { putString(stamp, due) }
}

class ReminderWorker(c: Context, params: WorkerParameters) : Worker(c, params) {
    override fun doWork(): Result {
        val c = applicationContext
        if (Account.active(c) != inputData.getString("user")) return Result.success()
        val account = Account.restore(c) ?: return Result.success()
        val note =
            account.db.notes().find { it.id == inputData.getString("note") }
                ?: return Result.success()
        if (note.alarm() != inputData.getString("due")) return Result.success()
        if (
            Build.VERSION.SDK_INT >= 33 &&
                c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) !=
                    PackageManager.PERMISSION_GRANTED
        )
            return Result.success()
        val manager = c.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(
                "reminders",
                c.getString(R.string.reminders),
                NotificationManager.IMPORTANCE_HIGH,
            )
        )
        manager.notify(
            note.id,
            1,
            Notification.Builder(c, "reminders")
                .setContentTitle(
                    note.optString("title").ifBlank { c.getString(R.string.reminders) }
                )
                .setContentText(note.plain().take(256))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setSmallIcon(R.drawable.notebook_mask)
                .setContentIntent(openNote(c, note.id))
                .setAutoCancel(true)
                .build(),
        )
        return Result.success()
    }
}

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
            account?.db?.close()
        }
    }
}
