package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Context
import android.text.format.DateUtils
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.ImageView
import android.widget.ListView
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.appcompat.app.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import org.json.JSONObject

/** What an open note asks of the user. */
internal enum class Asking(
    /** Whether that is what a sheet is for, or a popup where the screen is large. */
    val inSheet: Boolean = false
) {
    Add(true),
    Colors(true),
    More(true),
    Remind(true),
    Extras(true),
    Send,
    Link,
    Convert,
}

/**
 * What the sheets over an open note have to offer. A row closes its sheet and then acts, which may
 * [ask] for the next one. The colors and the backgrounds stay, to try one after the other.
 */
internal class EditorSheets(
    private val view: EditorView,
    private val account: Account,
    private val ask: (Asking?) -> Unit,
    /** Has the user let the app show its reminders. */
    private val permit: () -> Unit,
) {
    private val look = view.look
    private val draft = view.draft
    private val events = view.events
    private val media = view.media

    /** The rows of the sheet for this, or none when it takes something other than a sheet. */
    fun rows(asking: Asking): List<SheetRow> =
        when (asking) {
            Asking.Add -> add()
            Asking.Colors -> colors()
            Asking.More -> if (view.available) more() else trashed()
            Asking.Remind -> times()
            Asking.Extras -> extras()
            Asking.Send,
            Asking.Link,
            Asking.Convert -> emptyList()
        }

    private fun row(
        @DrawableRes icon: Int,
        @StringRes name: Int,
        enabled: Boolean = true,
        act: () -> Unit,
    ) =
        SheetRow.Action(icon, name, enabled) {
            ask(null)
            act()
        }

    private fun adds(@DrawableRes icon: Int, @StringRes name: Int, kind: String) =
        row(icon, name, view.editable && !media.busy) { media.add(kind) }

    private fun add() = buildList {
        add(adds(R.drawable.editor_camera, R.string.ed_photo, "camera"))
        add(adds(R.drawable.editor_image, R.string.ed_image, "image"))
        add(adds(R.drawable.editor_record, R.string.ed_record, "audio"))
        add(adds(R.drawable.editor_draw, R.string.ed_draw, "draw"))
        if (!draft.current.isList)
            add(adds(R.drawable.editor_boxes, R.string.ed_checkboxes, "list"))
    }

    private fun colors(): List<SheetRow> {
        fun choice(field: String, usual: String) = draft.current.optString(field).ifEmpty { usual }
        fun choose(field: String): (String) -> Unit = { name ->
            draft.update(content = false) { put(field, name) }
        }
        return listOf(
            SheetRow.Colors(choice("color", "default"), choose("color")),
            SheetRow.Backgrounds(choice("background", "none"), choose("background")),
        )
    }

    private fun trashed() =
        listOf(
            row(R.drawable.board_restore, R.string.restore) { events.mutate("restore") },
            row(R.drawable.board_delete_forever, R.string.purge) { events.turn("purgeThis") },
        )

    private fun more() = buildList {
        val open = !draft.current.optBoolean("locked")
        add(SheetRow.Edited(look.editedLabel(draft.current)))
        // Without anyone to share with the button for this one is at the top.
        if (view.page.shares)
            add(
                row(R.drawable.board_add_alert, R.string.ed_reminder_menu) {
                    events.turn("reminder")
                }
            )
        if (open) add(row(R.drawable.board_search, R.string.search_note) { view.find.open() })
        add(row(R.drawable.editor_copy, R.string.copy) { events.turn("copy") })
        add(row(R.drawable.editor_send, R.string.share) { ask(Asking.Send) })
        add(row(R.drawable.board_label, R.string.labels) { events.turn("labels") })
        add(row(R.drawable.board_delete, R.string.delete) { events.turn("confirmTrash") })
        add(row(R.drawable.board_help, R.string.help_feedback) { look.openHelp() })
        if (open) add(row(R.drawable.extras, R.string.extras) { ask(Asking.Extras) })
    }

    private fun times() = buildList {
        val (morning, _, evening) = account.hours()
        val now = LocalDateTime.now()
        val today = now.toLocalDate()
        fun offer(name: String, at: LocalDateTime) =
            add(
                SheetRow.Time(name, look.clock(at)) {
                    ask(null)
                    permit()
                    draft.update(content = false) {
                        val next = ReminderPlan(at.toLocalDate(), at.toLocalTime()).reminder()
                        val old = reminder()?.takeUnless { it.isNull("rrule") }
                        put("reminder", old?.snoozed(next.due()) ?: next)
                    }
                }
            )
        add(SheetRow.RemindMe())
        val later = now < today.atTime(evening)
        if (later) offer(look.getString(R.string.rem_later_today), today.atTime(evening))
        val tomorrow = today.plusDays(1)
        offer(look.getString(R.string.rem_tomorrow_morning), tomorrow.atTime(morning))
        if (!later) offer(look.getString(R.string.rem_tomorrow_evening), tomorrow.atTime(evening))
        val next = look.resources.getStringArray(R.array.next_days)[today.dayOfWeek.ordinal]
        offer(next, today.plusWeeks(1).atTime(morning))
        add(row(R.drawable.editor_clock, R.string.rem_pick) { events.turn("remind") })
    }

    /** What OpenKeep has and the reference does not. */
    private fun extras() = buildList {
        val note = draft.current
        val writes = note.optString("role") != "viewer"
        if (view.editable) {
            add(adds(R.drawable.editor_file, R.string.ed_file, "file"))
            if (!note.isList && note.hasText())
                add(adds(R.drawable.editor_boxes, R.string.ed_mixed, "mixed"))
            val entries = note.rows("attachments")
            if (entries.any { it.optString("kind") == "image" })
                add(adds(R.drawable.editor_words, R.string.ed_ocr, "ocr"))
            if (entries.any { it.optString("kind") == "audio" })
                add(adds(R.drawable.extra_transcript, R.string.ed_transcript, "transcript"))
        }
        fun turns(@DrawableRes icon: Int, @StringRes name: Int, page: String) =
            add(row(icon, name) { events.turn(page) })
        if (writes) {
            turns(R.drawable.extra_summary, R.string.summary, "summarize")
            turns(R.drawable.extra_title, R.string.suggest_title, "title")
            if (view.page.shares)
                turns(R.drawable.editor_person, R.string.collab_view_only, "collab/view")
        }
        turns(R.drawable.extra_markdown, R.string.markdown, "markdown")
        turns(R.drawable.extra_history, R.string.history, "history")
        turns(R.drawable.extra_window, R.string.new_window, "window")
        if (note.reminder() != null) {
            turns(R.drawable.extra_snooze, R.string.snooze_hour, "snooze")
            turns(R.drawable.extra_calendar, R.string.calendar, "calendar")
        }
    }
}

/** A time of day the way the device is set to write it. */
private fun Context.clock(at: LocalDateTime) = clock(at.atZone(ZoneId.systemDefault()).toInstant())

private fun Context.clock(at: Instant) =
    DateUtils.formatDateTime(this, at.toEpochMilli(), DateUtils.FORMAT_SHOW_TIME)

/** When the note was last changed, in the words of the reference. */
internal fun Context.editedLabel(note: JSONObject, now: Instant = Instant.now()): String {
    val at = runCatching { Instant.parse(note.optString("updatedAt")) }.getOrDefault(now)
    if (ChronoUnit.SECONDS.between(at, now) < 60) return getString(R.string.ed_edited_now)
    val here = ZoneId.systemDefault()
    val today = now.atZone(here).toLocalDate()
    return when (at.atZone(here).toLocalDate()) {
        today -> getString(R.string.ed_edited_today, clock(at))
        today.minusDays(1) -> getString(R.string.ed_edited_yesterday, clock(at))
        else -> {
            val date = DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_ALL
            val day = DateUtils.formatDateTime(this, at.toEpochMilli(), date)
            getString(R.string.ed_edited_before, day)
        }
    }
}

/** Asks whether the note goes to a Google document or to another app. */
@Composable
internal fun AskHowToSend(look: BoardContext, turn: (String) -> Unit, close: () -> Unit) {
    val ways =
        listOf(
            Way(R.drawable.editor_docs, R.string.doc_copy) { turn("docs") },
            Way(R.drawable.editor_apps, R.string.ed_send_other) { turn("send") },
        )
    AskWhich(look, ways, close = close)
}

/** One of the things that a dialog offers to do. */
internal class Way(
    @param:DrawableRes val icon: Int,
    @param:StringRes val title: Int,
    val go: () -> Unit,
)

/** Asks which of [ways] to go. */
@Composable
internal fun AskWhich(
    look: BoardContext,
    ways: List<Way>,
    @StringRes title: Int? = null,
    close: () -> Unit,
) {
    val now by rememberUpdatedState(ways)
    ShowDialog(remember { look.offer(ways, title) { now[it].go() } }, close)
}

/** The dialog that offers [ways]. It has [go] take the one at the place that was touched. */
internal fun BoardContext.offer(
    ways: List<Way>,
    @StringRes title: Int?,
    go: (Int) -> Unit = { ways[it].go() },
): AlertDialog {
    @SuppressLint("InflateParams")
    val list = LayoutInflater.from(this).inflate(R.layout.dialog_list, null) as ListView
    val builder = MaterialAlertDialogBuilder(this).setView(list)
    if (title != null) builder.setTitle(title)
    val dialog = builder.create()
    list.adapter = Ways(this, ways)
    list.setOnItemClickListener { _, _, position, _ ->
        dialog.dismiss()
        go(position)
    }
    return dialog
}

private class Ways(context: Context, ways: List<Way>) :
    ArrayAdapter<Way>(context, R.layout.dialog_icon_row, R.id.dialog_text, ways) {
    override fun getView(position: Int, old: View?, parent: ViewGroup) =
        super.getView(position, old, parent).apply {
            val way = getItem(position)!!
            findViewById<ImageView>(R.id.dialog_icon).setImageResource(way.icon)
            findViewById<TextView>(R.id.dialog_text).setText(way.title)
        }
}
