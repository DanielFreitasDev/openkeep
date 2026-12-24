package dev.openkeep.android

import android.content.Context
import android.os.Bundle
import android.text.format.DateFormat
import android.text.format.DateUtils
import android.util.AttributeSet
import android.view.View
import android.view.ViewGroup
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.compose.LocalActivity
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.widget.AppCompatSpinner
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentManager
import com.google.android.material.datepicker.CalendarConstraints
import com.google.android.material.datepicker.DateValidatorPointForward
import com.google.android.material.datepicker.MaterialDatePicker
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.divider.MaterialDivider
import com.google.android.material.timepicker.MaterialTimePicker
import com.google.android.material.timepicker.TimeFormat
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import org.json.JSONObject

/** Keep's "Pick a date & time" for the reminder of [note]. */
@Composable
internal fun PickReminder(
    note: JSONObject,
    hours: List<LocalTime>,
    save: (JSONObject) -> Unit,
    delete: () -> Unit,
    close: () -> Unit,
) {
    val context = boardContext()
    val manager = (LocalActivity.current as FragmentActivity).supportFragmentManager
    val saving by rememberUpdatedState(save)
    val deleting by rememberUpdatedState(delete)
    fun open(plan: ReminderPlan, state: Bundle? = null) =
        ReminderDialog(
            context,
            manager,
            plan,
            hours,
            save = { saving(it) },
            delete = if (note.reminder() == null) null else ({ deleting() }),
            state,
        )
    val picker =
        rememberSaveable(saver = Saver({ it.save() }, { open(ReminderPlan.restore(it), it) })) {
            open(note.reminder()?.let(ReminderPlan::of) ?: ReminderPlan.start())
        }
    ShowDialog(picker.dialog, close)
    DisposableEffect(picker) { onDispose(picker::leave) }
}

/** When a reminder is due and how it repeats, while the dialog is open. */
internal data class ReminderPlan(
    val date: LocalDate,
    /** Null for the whole day. */
    val time: LocalTime?,
    /** The cycle of a plain rule, picked by name. */
    val cycle: Cycle? = null,
    /** The rule of the last choice, "Custom…". It stands while [cycle] is null. */
    val rule: String? = null,
) {
    /** Whether it is still to come. A reminder for the whole of today is. */
    fun isAhead(now: LocalDateTime) = isAhead(time, now)

    /** Whether [time] on this day is still to come. */
    fun isAhead(time: LocalTime?, now: LocalDateTime) =
        if (time == null) date >= now.toLocalDate() else date.atTime(time) > now

    /** This one on another [day]. A time of today that has passed gives way to one of [hours]. */
    fun on(day: LocalDate, hours: List<LocalTime>, now: LocalDateTime): ReminderPlan {
        val moved = copy(date = day)
        if (day != now.toLocalDate() || moved.isAhead(now)) return moved
        return moved.copy(time = hours.firstOrNull { moved.isAhead(it, now) })
    }

    /** What the rule says, or null when nobody here can read it. */
    fun repeat() = rule?.let(Repeat::parse)?.from(date)

    fun reminder(zone: ZoneId = ZoneId.systemDefault()): JSONObject {
        val repeat = if (cycle == null) repeat() else null
        val day = repeat?.first(date) ?: date
        return obj(
            "remindAt" to day.atTime(time ?: ALL_DAY).atZone(zone).toInstant().toString(),
            "timezone" to zone.id,
            "rrule" to (cycle?.let { "FREQ=$it" } ?: repeat?.rule(day) ?: rule),
            "allDay" to (time == null),
        )
    }

    fun save() =
        Bundle().apply {
            putString("date", date.toString())
            putString("time", time?.toString())
            putString("cycle", cycle?.name)
            putString("rule", rule)
        }

    companion object {
        /** When the reminder of a whole day rings, as Google Tasks does. */
        private val ALL_DAY = LocalTime.of(9, 0)

        /** What Keep starts from: three hours from now, at the nearest half hour. */
        fun start(now: LocalDateTime = LocalDateTime.now()): ReminderPlan {
            val hour = now.plusHours(3).truncatedTo(ChronoUnit.HOURS)
            val start =
                when (now.minute) {
                    in 0..14 -> hour
                    in 15..44 -> hour.plusMinutes(30)
                    else -> hour.plusHours(1)
                }
            return ReminderPlan(start.toLocalDate(), start.toLocalTime())
        }

        fun of(reminder: JSONObject, zone: ZoneId = ZoneId.systemDefault()): ReminderPlan {
            val time = Instant.parse(reminder.getString("remindAt"))
            val due = time.atZone(zone)
            val whole = reminder.optBoolean("allDay")
            return ReminderPlan(
                if (whole) reminder.dayOf(time) else due.toLocalDate(),
                if (whole) null else due.toLocalTime(),
                rule = if (reminder.isNull("rrule")) null else reminder.getString("rrule"),
            )
        }

        fun restore(state: Bundle) =
            ReminderPlan(
                LocalDate.parse(state.getString("date")),
                state.getString("time")?.let(LocalTime::parse),
                state.getString("cycle")?.let(Cycle::valueOf),
                state.getString("rule"),
            )
    }
}

private class ReminderDialog(
    private val context: BoardContext,
    private val manager: FragmentManager,
    private var plan: ReminderPlan,
    /** Morning, afternoon and evening, as the account has them. */
    private val hours: List<LocalTime>,
    save: (JSONObject) -> Unit,
    delete: (() -> Unit)?,
    state: Bundle?,
) {
    private val today = LocalDate.now()
    private val content = View.inflate(context, R.layout.reminder_dialog, null)
    private val date: ChoiceField = content.findViewById(R.id.reminder_date)
    private val time: ChoiceField = content.findViewById(R.id.reminder_time)
    private val repeat: ChoiceField = content.findViewById(R.id.reminder_repeat)
    private var custom: RepeatDialog? = null

    val dialog: AlertDialog =
        MaterialAlertDialogBuilder(context).setTitle(R.string.rem_pick).setView(content).create()

    init {
        date.setUp(R.string.field_date, R.string.date_passed) { index ->
            if (index < days.size) moveTo(today.plusDays(days[index])) else pickDate(plan.date)
        }
        time.setUp(R.string.field_time, R.string.time_passed) { index ->
            if (index <= hours.size) setTime(hours.getOrNull(index)) else pickTime(plan.time)
        }
        repeat.setUp(R.string.field_repeat) { index ->
            when (index) {
                0 -> plan = plan.copy(cycle = null, rule = null)
                in 1..Cycle.entries.size -> plan = plan.copy(cycle = Cycle.entries[index - 1])
                else -> pickRepeat()
            }
            if (index <= Cycle.entries.size) show()
        }
        val button = content.findViewById<TextView>(R.id.reminder_save)
        button.setOnClickListener {
            val now = LocalDateTime.now()
            val late = plan.date < now.toLocalDate()
            date.fail(late)
            time.fail(!plan.isAhead(now))
            if (late || !plan.isAhead(now)) return@setOnClickListener
            save(plan.reminder())
            dialog.dismiss()
        }
        val cancel = content.findViewById<TextView>(R.id.reminder_cancel)
        cancel.setOnClickListener { dialog.dismiss() }
        val remove = content.findViewById<TextView>(R.id.reminder_delete)
        remove.isVisible = delete != null
        remove.setOnClickListener { delete?.invoke() }
        for (label in listOf(button, cancel, remove)) label.keepType(14f, 500)
        show()
        if (state != null) dialog.setOnShowListener { reopen(state) }
    }

    /** Fills the fields in from the plan. */
    private fun show() {
        val names = context.resources.getStringArray(R.array.next_days)
        val near = days.map(today::plusDays)
        val dates =
            listOf(
                context.getString(R.string.today),
                context.getString(R.string.tomorrow),
                names[today.dayOfWeek.ordinal],
            )
        date.show(
            dates.zip(near) { name, day -> Choice(name, day.words()) } +
                Choice(context.getString(R.string.date_pick), plan.date.words()),
            near.indexOf(plan.date).takeIf { it >= 0 } ?: near.size,
        )

        val now = LocalDateTime.now()
        val pick = context.getString(R.string.time_pick)
        val times =
            listOf(R.string.time_morning, R.string.time_afternoon, R.string.time_evening).zip(
                hours
            ) { name, hour ->
                val ahead = plan.date != today || plan.isAhead(hour, now)
                Choice(context.getString(name), hour.words(), hour.words(), ahead)
            } +
                Choice(context.getString(R.string.time_all_day)) +
                Choice(pick, plan.time?.words() ?: pick)
        time.show(times, if (plan.time == null) hours.size else times.lastIndex)

        val plain = listOf(R.string.daily, R.string.weekly, R.string.monthly, R.string.yearly)
        val choose = context.getString(R.string.repeat_custom)
        val rule = plan.repeat()?.words(context.resources)
        val repeats =
            listOf(Choice(context.getString(R.string.once))) +
                plain.map {
                    val name = context.getString(it)
                    Choice(name, context.getString(R.string.repeats, name))
                } +
                Choice(choose, rule?.let { context.getString(R.string.repeats, it) } ?: choose)
        repeat.show(
            repeats,
            plan.cycle?.let { it.ordinal + 1 } ?: if (plan.rule == null) 0 else repeats.lastIndex,
        )
    }

    private fun moveTo(day: LocalDate) {
        val now = LocalDateTime.now()
        plan = plan.on(day, hours, now)
        date.fail(day < today)
        if (day != today || plan.isAhead(now)) time.fail(false)
        show()
    }

    private fun setTime(chosen: LocalTime?) {
        plan = plan.copy(time = chosen)
        time.fail(!plan.isAhead(LocalDateTime.now()))
        show()
    }

    private fun pickDate(chosen: LocalDate?, mode: Int = MaterialDatePicker.INPUT_MODE_CALENDAR) {
        val limits =
            CalendarConstraints.Builder()
                .setStart(System.currentTimeMillis())
                .setValidator(DateValidatorPointForward.now())
        val picker =
            MaterialDatePicker.Builder.datePicker()
                .setCalendarConstraints(limits.build())
                .setInputMode(mode)
                .setSelection(chosen?.let { it.toEpochDay() * DateUtils.DAY_IN_MILLIS })
                .build()
        picker.addOnPositiveButtonClickListener {
            moveTo(LocalDate.ofEpochDay(it / DateUtils.DAY_IN_MILLIS))
        }
        picker.addOnDismissListener { show() }
        picker.show(manager, DATE)
    }

    private fun pickTime(chosen: LocalTime?, mode: Int = MaterialTimePicker.INPUT_MODE_CLOCK) {
        val whole = DateFormat.is24HourFormat(context)
        val start = chosen ?: LocalTime.now()
        val picker =
            MaterialTimePicker.Builder()
                .setTimeFormat(if (whole) TimeFormat.CLOCK_24H else TimeFormat.CLOCK_12H)
                .setHour(start.hour)
                .setMinute(start.minute)
                .setInputMode(mode)
                .build()
        picker.addOnPositiveButtonClickListener {
            setTime(LocalTime.of(picker.hour, picker.minute))
        }
        picker.addOnDismissListener { show() }
        picker.show(manager, TIME)
    }

    private fun pickRepeat(state: Bundle? = null) {
        val start = plan.cycle?.let(::Repeat) ?: plan.repeat() ?: Repeat(Cycle.DAILY)
        val picker =
            RepeatDialog(context, plan.date, start) {
                plan = plan.copy(cycle = null, rule = it?.rule(plan.date))
            }
        picker.setOnDismissListener {
            custom = null
            show()
        }
        custom = picker
        if (state == null) picker.show() else picker.onRestoreInstanceState(state)
    }

    fun save() = plan.save().apply { putBundle(REPEAT, custom?.onSaveInstanceState()) }

    /** Takes what is above the dialog away with it. */
    fun leave() {
        custom?.setOnDismissListener(null)
        custom?.dismiss()
    }

    /** Brings back above the dialog what was there before the activity was created anew. */
    private fun reopen(state: Bundle) {
        state.getBundle(REPEAT)?.let(::pickRepeat)
        // The system restored these two, but under the dialog and without what they answer to.
        val dates = manager.findFragmentByTag(DATE) as? MaterialDatePicker<*>
        if (dates != null) {
            dates.dismiss()
            val chosen = dates.selection as? Long
            pickDate(
                chosen?.let { LocalDate.ofEpochDay(it / DateUtils.DAY_IN_MILLIS) },
                dates.inputMode,
            )
        }
        val clock = manager.findFragmentByTag(TIME) as? MaterialTimePicker
        if (clock != null) {
            clock.dismiss()
            pickTime(LocalTime.of(clock.hour, clock.minute), clock.inputMode)
        }
    }

    private fun LocalDate.words() =
        DateUtils.formatDateTime(
            context,
            atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli(),
            DateUtils.FORMAT_SHOW_DATE,
        )

    private fun LocalTime.words() =
        DateUtils.formatDateTime(
            context,
            today.atTime(this).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli(),
            DateUtils.FORMAT_SHOW_TIME,
        )

    private companion object {
        /** How many days from today the first choices of a date are. */
        val days = listOf(0L, 1L, 7L)
        const val DATE = "reminder-date"
        const val TIME = "reminder-time"
        const val REPEAT = "repeat"
    }
}

/** What a field offers: a [name] in its list, with a [hint] beside it, and [shown] once chosen. */
internal class Choice(
    val name: String,
    val shown: String = name,
    val hint: String? = null,
    val enabled: Boolean = true,
) {
    override fun toString() = shown
}

/** A field of the dialog: what is chosen, over a line, and below it what is wrong with that. */
internal class ChoiceField(context: Context, attrs: AttributeSet) : LinearLayout(context, attrs) {
    private val choices = Choices(context)
    private val spinner: ChoiceSpinner
    private val line: MaterialDivider
    private val error: TextView
    private var name = ""

    init {
        orientation = VERTICAL
        inflate(context, R.layout.reminder_field, this)
        spinner = findViewById(R.id.field_choices)
        line = findViewById(R.id.field_line)
        error = findViewById(R.id.field_error)
        spinner.adapter = choices
        error.keepType(12f, 500, tracking = CAPTION_TRACKING)
    }

    fun setUp(name: Int, problem: Int? = null, picked: (Int) -> Unit) {
        this.name = context.getString(name)
        problem?.let(error::setText)
        spinner.picked = picked
    }

    fun show(options: List<Choice>, chosen: Int) {
        choices.setNotifyOnChange(false)
        choices.clear()
        choices.addAll(options)
        choices.notifyDataSetChanged()
        spinner.show(chosen)
        spinner.contentDescription =
            context.getString(R.string.field_chosen, name, options[chosen].shown)
    }

    fun fail(wrong: Boolean) {
        if (error.isInvisible != wrong) return
        error.isInvisible = !wrong
        line.dividerColor =
            context.themeColor(
                if (wrong) androidx.appcompat.R.attr.colorError
                else com.google.android.material.R.attr.colorOutline
            )
    }
}

/** A spinner that tells what was picked from its list, also when that was already chosen. */
internal class ChoiceSpinner(context: Context, attrs: AttributeSet) :
    AppCompatSpinner(context, attrs) {
    var picked: ((Int) -> Unit)? = null

    /** Shows the choice at [index] without calling it picked. */
    fun show(index: Int) = super.setSelection(index)

    // A tap in the list comes through here.
    override fun setSelection(position: Int) {
        super.setSelection(position)
        picked?.invoke(position)
    }
}

private class Choices(context: Context) :
    ArrayAdapter<Choice>(context, R.layout.reminder_chosen, R.id.choice) {
    init {
        setDropDownViewResource(R.layout.reminder_choice)
    }

    // The list is as wide as what the field shows, whichever choices are wider.
    override fun getView(position: Int, convertView: View?, parent: ViewGroup) =
        super.getView((parent as AdapterView<*>).selectedItemPosition, convertView, parent)

    override fun getDropDownView(position: Int, convertView: View?, parent: ViewGroup): View {
        val view = super.getDropDownView(position, convertView, parent)
        val choice = getItem(position)!!
        val name = view.findViewById<TextView>(R.id.choice)
        val hint = view.findViewById<TextView>(R.id.choice_hint)
        name.text = choice.name
        hint.text = choice.hint
        val faded = if (choice.enabled) null else context.themeColor(R.attr.boardFaded)
        name.setTextColor(faded ?: context.themeColor(R.attr.boardInk))
        hint.setTextColor(faded ?: context.themeColor(R.attr.boardHint))
        return view
    }

    override fun areAllItemsEnabled() = false

    override fun isEnabled(position: Int) = getItem(position)!!.enabled
}
