package dev.openkeep.android

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Paint
import android.text.format.DateUtils
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.graphics.ColorUtils
import com.google.android.flexbox.FlexboxLayout
import com.google.android.material.R.attr.colorOnSecondaryContainer
import com.google.android.material.R.attr.colorOnSurface
import com.google.android.material.R.attr.colorOnSurfaceVariant
import com.google.android.material.R.attr.colorSecondaryContainer
import com.google.android.material.R.attr.colorSurfaceContainerHighest
import com.google.android.material.chip.Chip
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import org.json.JSONObject

/** A reminder as the chips of cards and notes word it: "Tomorrow, 8:00 AM", or only the day. */
internal class Due(context: Context, reminder: JSONObject) {
    private val done = reminder.optBoolean("done")
    private val repeats = !reminder.isNull("rrule") && reminder.optString("rrule").isNotEmpty()
    private val text: String
    val spoken: String
    private val past: Boolean

    init {
        val due = Instant.parse(reminder.due())
        val timed = !reminder.isAllDay()
        val here = ZoneId.systemDefault()
        // A whole day is the one it was in the place where the reminder was made.
        val day = if (timed) due.atZone(here).toLocalDate() else reminder.day()
        val today = LocalDate.now()
        val name =
            when (day) {
                today.minusDays(1) -> R.string.yesterday
                today -> R.string.today
                today.plusDays(1) -> R.string.tomorrow
                else -> null
            }?.let(context::getString)
        fun format(at: Instant, flags: Int) =
            DateUtils.formatDateTime(context, at.toEpochMilli(), flags)
        // The year only shows when it is another one.
        val date = DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_ALL
        val words = name ?: format(day.atStartOfDay(here).toInstant(), date)
        text =
            if (timed)
                context.getString(
                    R.string.day_time,
                    words,
                    format(due, DateUtils.FORMAT_SHOW_TIME),
                )
            else words
        past = if (timed) due < Instant.now() else day < today
        val kind =
            if (done) if (repeats) R.string.recurring_done else R.string.reminder_done
            else if (repeats) R.string.card_recurring else R.string.card_reminder
        spoken = context.getString(kind, text)
    }

    /** Puts it on [chip]. What is over is fainter, and what is done has a line through it. */
    fun show(chip: Chip, colors: ChipColors) {
        val ink = colors.reminderInk.let { if (past) ColorUtils.setAlphaComponent(it, 166) else it }
        chip.chipBackgroundColor = ColorStateList.valueOf(colors.reminderFill)
        chip.setTextColor(ink)
        chip.text = text
        chip.contentDescription = spoken
        val line = Paint.STRIKE_THRU_TEXT_FLAG
        chip.paintFlags = if (done) chip.paintFlags or line else chip.paintFlags and line.inv()
        chip.setChipIconResource(R.drawable.board_alarm)
        chip.chipIcon?.setTint(ink)
        chip.closeIconTint = ColorStateList.valueOf(ink)
        chip.isCloseIconVisible = repeats
    }
}

/** The colors of the chips on a note whose own color is [tint], if it has one. */
internal class ChipColors(context: Context, @ColorInt tint: Int?, dark: Boolean) {
    private val own =
        tint?.let {
            val veil = ColorUtils.setAlphaComponent(Color.WHITE, if (dark) 38 else 153)
            ColorUtils.compositeColors(veil, it)
        }

    @ColorInt val fill = own ?: context.themeColor(colorSurfaceContainerHighest)
    @ColorInt
    val ink = context.themeColor(if (own == null) colorOnSurfaceVariant else colorOnSurface)
    @ColorInt val reminderFill = own ?: if (dark) 0x15ffffff else 0xffebebeb.toInt()
    @ColorInt val reminderInk = if (own == null) context.themeColor(R.attr.boardInk) else ink
}

/** What an open note has below its text: its reminder, its labels and who shares it. */
@Composable
internal fun NoteDetails(
    note: JSONObject,
    labels: List<JSONObject>,
    user: String,
    open: (String) -> Unit,
) {
    val context = boardContext()
    val opening by rememberUpdatedState(open)
    val reminder = note.shownReminder()
    val names = note.ids().let { ids -> labels.filter { it.id in ids } }.map { it.name }
    val people =
        note
            .rows("collaborators")
            .filter { it.optString("userId") != user }
            .map { it.optString("name").ifBlank { it.optString("email") } }
    if (reminder == null && names.isEmpty() && people.isEmpty()) return
    val shown = listOf(reminder?.toString(), names, people, note.optString("color"))
    AndroidView(
        { LayoutInflater.from(context).inflate(R.layout.editor_details, null) as FlexboxLayout },
        Modifier.fillMaxWidth().padding(top = 16.dp),
    ) { row ->
        if (row.tag == shown) return@AndroidView
        row.tag = shown
        row.removeAllViews()
        val colors = ChipColors(context, noteTint(note, context.dark), context.dark)
        if (reminder != null)
            row.addChip().run {
                Due(context, reminder).show(this, colors)
                setOnClickListener { opening("reminder") }
            }
        for (name in names)
            row.addChip().run {
                text = name
                setTextColor(colors.ink)
                chipBackgroundColor = ColorStateList.valueOf(colors.fill)
                contentDescription = context.getString(R.string.label_named, name)
                setOnClickListener { opening("labels") }
            }
        for (person in people) row.addPerson(person).setOnClickListener { opening("collab") }
    }
}

private fun FlexboxLayout.addChip(): Chip {
    val chip = LayoutInflater.from(context).inflate(R.layout.editor_chip, this, false) as Chip
    addView(chip)
    return chip
}

/** Keep has the person's picture here. OpenKeep's people have none. */
private fun FlexboxLayout.addPerson(name: String): View {
    val size = context.pixels(40f)
    val disc =
        TextView(context).apply {
            keepType(18f)
            text = name.take(1).uppercase()
            gravity = Gravity.CENTER
            setTextColor(context.themeColor(colorOnSecondaryContainer))
            background = context.getDrawable(R.drawable.board_circle)!!.mutate()
            background.setTint(context.themeColor(colorSecondaryContainer))
            contentDescription = context.getString(R.string.shared_with, name)
            tooltipText = contentDescription
        }
    addView(disc, FlexboxLayout.LayoutParams(size, size))
    return disc
}
