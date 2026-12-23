package dev.openkeep.android

import android.annotation.SuppressLint
import android.app.DatePickerDialog
import android.app.Dialog
import android.content.Context
import android.os.Bundle
import android.util.AttributeSet
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.RadioGroup
import android.widget.Spinner
import android.widget.Switch
import android.widget.TextView
import android.widget.ToggleButton
import androidx.annotation.PluralsRes
import androidx.core.os.BundleCompat
import androidx.core.view.children
import androidx.core.view.isVisible
import androidx.core.widget.doAfterTextChanged
import java.io.Serializable
import java.text.DateFormatSymbols
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.ZoneId
import java.util.Calendar

/** What the controls of [RepeatDialog] say, also those that the others hide. */
internal data class RepeatForm(
    val on: Boolean,
    val cycle: Cycle,
    val every: Int,
    val days: Set<DayOfWeek>,
    val month: Month,
    val end: End,
    val until: LocalDate,
    val times: Int,
) : Serializable {
    /** Which day of the month a monthly rule means. */
    enum class Month {
        SAME_DAY,
        SAME_WEEKDAY,
        LAST_DAY,
    }

    enum class End {
        NEVER,
        DATE,
        TIMES,
    }

    /** Whether the weekly rule names a day. Every other rule is whole as it is. */
    val isWhole
        get() = cycle != Cycle.WEEKLY || days.isNotEmpty()

    /** The rule for a reminder that starts on [date], or null for none. */
    fun repeat(date: LocalDate): Repeat? {
        if (!on) return null
        val weekday = cycle == Cycle.MONTHLY && month == Month.SAME_WEEKDAY
        return Repeat(
            cycle,
            every,
            days =
                when {
                    cycle == Cycle.WEEKLY -> days
                    weekday -> setOf(date.dayOfWeek)
                    else -> emptySet()
                },
            week = if (weekday) date.week else null,
            monthDay =
                when {
                    cycle != Cycle.MONTHLY || weekday -> null
                    month == Month.LAST_DAY -> -1
                    else -> date.dayOfMonth
                },
            until = until.takeIf { end == End.DATE },
            times = if (end == End.TIMES) times else 0,
        )
    }

    companion object {
        private const val serialVersionUID = 1L

        fun of(rule: Repeat, date: LocalDate) =
            RepeatForm(
                on = true,
                rule.cycle,
                rule.every,
                rule.days.takeIf { rule.cycle == Cycle.WEEKLY && it.isNotEmpty() }
                    ?: setOf(date.dayOfWeek),
                when {
                    rule.week != null -> Month.SAME_WEEKDAY
                    rule.monthDay == -1 -> Month.LAST_DAY
                    else -> Month.SAME_DAY
                },
                when {
                    rule.until != null -> End.DATE
                    rule.times > 0 -> End.TIMES
                    else -> End.NEVER
                },
                rule.until
                    ?: when (rule.cycle) {
                        Cycle.MONTHLY -> date.plusMonths(3)
                        Cycle.YEARLY -> date.plusYears(3)
                        else -> date.plusMonths(1)
                    },
                rule.times.coerceAtLeast(1),
            )
    }
}

/** The place of this day among its month's days of the same name, as Keep counts: -1 is the last. */
private val LocalDate.week
    get() = if (isInLastWeek) -1 else weekOfMonth

/**
 * Keep's picker for how a reminder that starts on [date] repeats, opened on the rule [start].
 * [done] gets the rule it is left with, or null when that is none.
 */
internal class RepeatDialog(
    private val board: BoardContext,
    private val date: LocalDate,
    start: Repeat,
    private val done: (Repeat?) -> Unit,
) : Dialog(board) {
    private var form = RepeatForm.of(start, date)
    private var calendar: DatePickerDialog? = null

    init {
        requestWindowFeature(Window.FEATURE_NO_TITLE)
        setContentView(layoutInflater.inflate(R.layout.repeat_dialog, null))
    }

    private val switch: Switch = findViewById(R.id.repeat_switch)
    private val cycle: Spinner = findViewById(R.id.repeat_cycle)
    private val everyBefore: TextView = findViewById(R.id.repeat_every_before)
    private val every: EditText = findViewById(R.id.repeat_every)
    private val everyAfter: TextView = findViewById(R.id.repeat_every_after)
    private val week: ViewGroup = findViewById(R.id.repeat_week)
    private val weekRest: ViewGroup = findViewById(R.id.repeat_week_rest)
    private val month: RadioGroup = findViewById(R.id.repeat_month)
    private val end: Spinner = findViewById(R.id.repeat_end)
    private val times: EditText = findViewById(R.id.repeat_times)
    private val timesAfter: TextView = findViewById(R.id.repeat_times_after)
    private val until: TextView = findViewById(R.id.repeat_until)
    private val finish: TextView = findViewById(R.id.repeat_done)
    private val days = layDaysOut()

    init {
        val resources = board.resources
        switch.isChecked = form.on
        switch.setOnCheckedChangeListener { _, on -> change { copy(on = on) } }

        cycle.adapter =
            ArrayAdapter(
                    context,
                    R.layout.repeat_cycle,
                    R.id.choice,
                    resources.getStringArray(R.array.repeat_cycles),
                )
                .apply { setDropDownViewResource(R.layout.repeat_choice) }
        cycle.onPick { change { copy(cycle = Cycle.entries[it]) } }
        every.count(1..99) {
            if (it == null) check() else change(everything = false) { copy(every = it) }
        }

        findViewById<TextView>(R.id.repeat_same_weekday).text =
            resources.nthDay(date.dayOfWeek, date.week)
        findViewById<View>(R.id.repeat_last_day).isVisible =
            date.dayOfMonth == date.lengthOfMonth()
        month.setOnCheckedChangeListener { _, id ->
            change { copy(month = RepeatForm.Month.entries[months.indexOf(id)]) }
        }

        end.adapter = Ends()
        end.onPick { change { copy(end = RepeatForm.End.entries[it]) } }
        times.count(1..730) { change(everything = false) { copy(times = it ?: 5) } }
        until.contentDescription = resources.getString(R.string.repeat_change_end)
        until.setOnClickListener { pickEnd().show() }

        finish.setOnClickListener {
            done(form.repeat(date))
            dismiss()
        }
        val plain = KeepFonts.face(board, 400)
        for (view in month.children + every + times) (view as TextView).typeface = plain
        finish.keepType(14f, 500)
        fill()
    }

    /** Names the buttons from the first day of the reader's week on, in one row if they fit. */
    private fun layDaysOut(): Map<DayOfWeek, ToggleButton> {
        val inOneRow = board.resources.configuration.screenWidthDp > 450
        weekRest.isVisible = !inOneRow
        val first = if (inOneRow) 7 else 4
        week.children.drop(first).forEach { it.isVisible = false }
        val buttons = week.children.take(first) + weekRest.children.take(7 - first)
        val names = DateFormatSymbols().shortWeekdays
        val start = Calendar.getInstance().firstDayOfWeek
        return buttons.withIndex().associate { (index, view) ->
            val sunday = (start - 1 + index) % 7
            val day = DayOfWeek.entries.first { it.sundayFirst == sunday }
            val button = view as ToggleButton
            button.textOn = names[sunday + 1]
            button.textOff = names[sunday + 1]
            button.isChecked = day in form.days
            button.setOnCheckedChangeListener { _, on ->
                change { copy(days = if (on) days + day else days - day) }
            }
            day to button
        }
    }

    /** Takes a change in, and unless it was typed fills [everything] in anew. */
    private fun change(everything: Boolean = true, edit: RepeatForm.() -> RepeatForm) {
        val next = form.edit()
        if (next == form) return check()
        form = next
        if (everything) fill() else words()
    }

    private fun fill() {
        val parts = days.values + month.children + cycle + every + end + times + until
        for (view in parts + everyBefore + everyAfter + timesAfter) view.isEnabled = form.on
        cycle.setSelection(form.cycle.ordinal)
        every.say(form.every)
        week.isVisible = form.cycle == Cycle.WEEKLY
        weekRest.isVisible = week.isVisible && days.size > week.children.count { it.isVisible }
        for ((day, button) in days) button.isChecked = day in form.days
        month.isVisible = form.cycle == Cycle.MONTHLY
        month.check(months[form.month.ordinal])
        end.setSelection(form.end.ordinal)
        times.isVisible = form.end == RepeatForm.End.TIMES
        times.say(form.times)
        timesAfter.isVisible = times.isVisible
        until.isVisible = form.end == RepeatForm.End.DATE
        until.text = form.until.numeric()
        words()
    }

    /** Fits the words around the numbers to them. */
    private fun words() {
        val (before, after) =
            phrase(
                when (form.cycle) {
                    Cycle.DAILY -> R.plurals.repeat_every_day
                    Cycle.WEEKLY -> R.plurals.repeat_every_week
                    Cycle.MONTHLY -> R.plurals.repeat_every_month
                    Cycle.YEARLY -> R.plurals.repeat_every_year
                },
                form.every,
            )
        everyBefore.text = before
        everyAfter.text = after
        timesAfter.text = phrase(R.plurals.repeat_end_times, form.times).last()
        check()
    }

    /** Lets the reader finish when nothing is missing. */
    private fun check() {
        val typed = every.text.isNotEmpty() && !(times.isVisible && times.text.isEmpty())
        finish.isEnabled = !form.on || typed && form.isWhole
    }

    /** What comes before and after the number in words that count [amount] things. */
    private fun phrase(@PluralsRes words: Int, amount: Int) =
        board.resources.getQuantityString(words, amount).split("%d").map(String::trim)

    private fun pickEnd() =
        DatePickerDialog(
                board,
                { _, year, month, day ->
                    change { copy(until = LocalDate.of(year, month + 1, day)) }
                },
                form.until.year,
                form.until.monthValue - 1,
                form.until.dayOfMonth,
            )
            .also {
                val first = date.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
                it.datePicker.minDate = first
                calendar = it
            }

    override fun onStop() {
        calendar?.dismiss()
        super.onStop()
    }

    override fun onSaveInstanceState(): Bundle {
        val state = super.onSaveInstanceState()
        state.putSerializable("form", form)
        val open = calendar?.takeIf { it.isShowing }
        if (open != null) state.putBundle("calendar", open.onSaveInstanceState())
        return state
    }

    override fun onRestoreInstanceState(state: Bundle) {
        BundleCompat.getSerializable(state, "form", RepeatForm::class.java)?.let { form = it }
        super.onRestoreInstanceState(state)
        switch.isChecked = form.on
        fill()
        state.getBundle("calendar")?.let { pickEnd().onRestoreInstanceState(it) }
    }

    /** The ways to end, in full in the list and once chosen up to what is filled in beside them. */
    private inner class Ends :
        ArrayAdapter<String>(
            context,
            R.layout.repeat_end,
            R.id.choice,
            listOf(R.string.repeat_forever, R.string.repeat_to_date, R.string.repeat_for_times)
                .map(board::getString),
        ) {
        init {
            setDropDownViewResource(R.layout.repeat_choice)
        }

        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
            val view = super.getView(position, convertView, parent)
            val name = view.findViewById<TextView>(R.id.choice)
            when (RepeatForm.End.entries[position]) {
                RepeatForm.End.NEVER -> {}
                RepeatForm.End.DATE ->
                    name.text = board.getString(R.string.repeat_end_date, "").trim()
                RepeatForm.End.TIMES ->
                    name.text = phrase(R.plurals.repeat_end_times, form.times).first()
            }
            return view
        }
    }

    private companion object {
        /** The choices of a monthly rule, in the order of [RepeatForm.Month]. */
        val months = listOf(R.id.repeat_same_day, R.id.repeat_same_weekday, R.id.repeat_last_day)
    }
}

private fun Spinner.onPick(pick: (Int) -> Unit) {
    onItemSelectedListener =
        object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(list: AdapterView<*>, view: View?, index: Int, id: Long) =
                pick(index)

            override fun onNothingSelected(list: AdapterView<*>) {}
        }
}

/** Keeps the number typed here within [range]. [changed] gets null when there is none. */
private fun EditText.count(range: IntRange, changed: (Int?) -> Unit) {
    doAfterTextChanged { text ->
        val typed = text.toString().toIntOrNull()
        val number = typed?.coerceIn(range)
        if (typed != number) text?.replace(0, text.length, "%d".format(number))
        else changed(number)
    }
}

private fun EditText.say(number: Int) {
    val words = "%d".format(number)
    if (text.toString() != words) setText(words)
}

/** A day of the week to turn on and off, as wide as it is tall. Keep's is a plain toggle too. */
@SuppressLint("AppCompatCustomView")
internal class DayButton(context: Context, attrs: AttributeSet) : ToggleButton(context, attrs) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        var width = measuredWidth
        var height = measuredHeight
        val fixedWidth = MeasureSpec.getMode(measuredWidthAndState) == MeasureSpec.EXACTLY
        val fixedHeight = MeasureSpec.getMode(measuredHeightAndState) == MeasureSpec.EXACTLY
        if (width < height && !fixedHeight) height = width
        else if (height < width && !fixedWidth) width = height
        setMeasuredDimension(width, height)
    }
}
