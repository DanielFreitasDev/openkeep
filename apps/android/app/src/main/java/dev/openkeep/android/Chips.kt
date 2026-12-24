package dev.openkeep.android

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Paint
import android.text.format.DateUtils
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.graphics.ColorUtils
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.google.android.flexbox.FlexboxLayout
import com.google.android.material.R.attr.colorOnSecondaryContainer
import com.google.android.material.R.attr.colorOnSurface
import com.google.android.material.R.attr.colorOnSurfaceVariant
import com.google.android.material.R.attr.colorSecondaryContainer
import com.google.android.material.R.attr.colorSurfaceContainerHighest
import com.google.android.material.chip.Chip
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.delay
import org.json.JSONObject

/**
 * The time at which the reminders of these [notes] last came to look another way: when one was due,
 * or when what had been "Tomorrow" became "Today".
 */
@Composable
internal fun reminderTime(notes: List<JSONObject>): Instant {
    var time by remember { mutableStateOf(Instant.now()) }
    val next =
        remember(notes, time) {
            val here = ZoneId.systemDefault()
            val tomorrow = LocalDate.now().plusDays(1).atStartOfDay(here).toInstant()
            val ahead = notes.mapNotNull { it.shownReminder()?.over() }.filter { it > time }
            (ahead + tomorrow).min()
        }
    LaunchedEffect(next, time) {
        delay(Duration.between(Instant.now(), next).toMillis() + 1)
        time = Instant.now()
    }
    // That wait stands still while the device sleeps.
    LifecycleEventEffect(Lifecycle.Event.ON_START) {
        if (Instant.now() >= next) time = Instant.now()
    }
    return time
}

/** A reminder as the chips of cards and notes word it: "Tomorrow, 8:00 AM", or only the day. */
internal class Due(context: Context, reminder: JSONObject) {
    private val done = reminder.isComplete()
    private val repeats = !reminder.isNull("rrule") && reminder.optString("rrule").isNotEmpty()
    val text: String
    val spoken: String
    private val past = reminder.over() <= Instant.now()

    init {
        val due = reminder.due()
        val timed = !reminder.isAllDay()
        val here = ZoneId.systemDefault()
        // A whole day is the one it was in the place where the reminder was made.
        val day = if (timed) due.atZone(here).toLocalDate() else reminder.dayOf(due)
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
                context.getString(R.string.day_time, words, format(due, DateUtils.FORMAT_SHOW_TIME))
            else words
        val kind =
            if (done) if (repeats) R.string.recurring_done else R.string.reminder_done
            else if (repeats) R.string.card_recurring else R.string.card_reminder
        spoken = context.getString(kind, text)
    }

    /** Puts it on [chip]. What is over is fainter, and what is done has a line through it. */
    fun show(chip: Chip, @ColorInt fill: Int, @ColorInt color: Int) {
        val ink = if (past) ColorUtils.setAlphaComponent(color, 166) else color
        chip.chipBackgroundColor = ColorStateList.valueOf(fill)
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

/** The colors of the chips on a note with this [color] and this [drawing] in the background. */
internal class ChipColors(context: Context, color: String, drawing: String, dark: Boolean) {
    private val own =
        artTint(drawing, dark)
            ?: noteTint(color, dark)?.let {
                val veil = ColorUtils.setAlphaComponent(Color.WHITE, if (dark) 38 else 153)
                ColorUtils.compositeColors(veil, it)
            }

    constructor(
        context: Context,
        note: JSONObject,
        dark: Boolean,
    ) : this(context, note.optString("color"), note.optString("background"), dark)

    @ColorInt val fill = own ?: context.themeColor(colorSurfaceContainerHighest)
    @ColorInt
    val ink = context.themeColor(if (own == null) colorOnSurfaceVariant else colorOnSurface)
    @ColorInt val reminderFill = own ?: if (dark) 0x15ffffff else 0xffebebeb.toInt()
    @ColorInt val reminderInk = if (own == null) context.themeColor(R.attr.boardInk) else ink
}

/**
 * What an open note has below its text at this [time]: its reminder, its labels, who shares it, and
 * its color when the background hides that.
 */
internal data class NoteDetails(
    private val reminder: String?,
    private val labels: List<String>,
    private val refused: Boolean,
    private val people: List<String>,
    private val color: String,
    private val drawing: String,
    private val hidden: String?,
    private val time: Instant,
) {
    constructor(
        note: JSONObject,
        labels: List<JSONObject>,
        user: String,
        time: Instant,
    ) : this(
        note.shownReminder()?.toString(),
        note.ids().let { ids -> labels.filter { it.id in ids } }.map { it.name },
        note.has(REFUSED),
        note
            .rows("collaborators")
            .filter { it.optString("userId") != user }
            .map { it.optString("name").ifBlank { it.optString("email") } },
        note.optString("color"),
        note.optString("background"),
        note.hiddenColor(),
        time,
    )

    fun isEmpty() =
        reminder == null && labels.isEmpty() && !refused && people.isEmpty() && hidden == null

    /** Fills [row], where a tap has [open] turn to what it shows. */
    fun show(row: FlexboxLayout, context: BoardContext, open: (String) -> Unit) {
        if (row.tag == this) return
        row.tag = this
        row.removeAllViews()
        val colors = ChipColors(context, color, drawing, context.dark)
        if (reminder != null)
            row.addChip().run {
                Due(context, JSONObject(reminder))
                    .show(this, colors.reminderFill, colors.reminderInk)
                setOnClickListener { open("reminder") }
            }
        for (name in labels) row.addChip().run {
            text = name
            setTextColor(colors.ink)
            chipBackgroundColor = ColorStateList.valueOf(colors.fill)
            contentDescription = context.getString(R.string.label_named, name)
            setOnClickListener { open("labels") }
        }
        val size = context.pixels(40f)
        val look = { _: View -> open("collab/look") }
        if (refused) {
            val sign = refusedSign(context)
            sign.setOnClickListener(look)
            row.addView(sign, FlexboxLayout.LayoutParams(size, size))
        }
        for (person in people) row.addPerson(person).setOnClickListener(look)
        if (hidden != null) {
            val swatch = ColorSwatch(context, hidden)
            swatch.setOnClickListener { open("palette") }
            row.addView(swatch, FlexboxLayout.LayoutParams(size, size))
        }
    }
}

/** What shows on a note that could not be shared with everybody it was to be shared with. */
internal fun refusedSign(context: Context) =
    ImageView(context).apply {
        setImageResource(R.drawable.collab_error)
        scaleType = ImageView.ScaleType.FIT_XY
        setColorFilter(context.themeColor(R.attr.boardInk))
        alpha = .54f
        contentDescription = context.getString(R.string.collab_some_refused)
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
