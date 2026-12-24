package dev.openkeep.android

import android.content.res.Resources
import android.text.format.DateUtils
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.MonthDay
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters.previousOrSame
import java.util.Locale

/** The units a [Repeat] counts in, by their names in a rule. */
internal enum class Cycle {
    DAILY,
    WEEKLY,
    MONTHLY,
    YEARLY,
}

/** How a reminder repeats: a recurrence rule (RFC 5545) as far as Keep's picker goes. */
internal data class Repeat(
    val cycle: Cycle,
    val every: Int = 1,
    /** The days of a weekly one, or the one day that [week] counts in a monthly one. */
    val days: Set<DayOfWeek> = emptySet(),
    /** A monthly one's first to fourth such day in the month, or its last when -1. */
    val week: Int? = null,
    /** A monthly one's day of the month, or its last when -1. */
    val monthDay: Int? = null,
    val until: LocalDate? = null,
    val times: Int = 0,
) {
    /** Says what a rule leaves to the [date] it starts on: the day of the week or of the month. */
    fun from(date: LocalDate) =
        when {
            cycle == Cycle.WEEKLY && days.isEmpty() -> copy(days = setOf(date.dayOfWeek))
            cycle == Cycle.MONTHLY && week == null && monthDay == null ->
                copy(monthDay = date.dayOfMonth)
            else -> this
        }

    /** The rule for a reminder that starts on [date], in the short form if that says it all. */
    fun rule(date: LocalDate): String {
        if (from(date) == Repeat(cycle).from(date)) return "FREQ=$cycle"
        return buildList {
                add("FREQ=$cycle")
                if (every > 1) add("INTERVAL=$every")
                // The server reads this as the time on the reminder's own clock.
                if (until != null) add("UNTIL=${until.format(compact)}T235959Z")
                if (times > 0) add("COUNT=$times")
                if (days.isNotEmpty())
                    add(
                        inOrder().joinToString(",", prefix = "BYDAY=") {
                            "${week ?: ""}${it.name.take(2)}"
                        }
                    )
                if (monthDay != null) add("BYMONTHDAY=$monthDay")
            }
            .joinToString(";")
    }

    /** The first day from [date] on that the rule names. */
    fun first(date: LocalDate) = generateSequence(date) { it.plusDays(1) }.first(::names)

    /** The day it falls on after [date], which is one as well, unless it ends there. */
    fun next(date: LocalDate): LocalDate? {
        val (unit, start) =
            when (cycle) {
                Cycle.DAILY -> ChronoUnit.DAYS to date
                Cycle.WEEKLY -> ChronoUnit.WEEKS to date.with(previousOrSame(DayOfWeek.MONDAY))
                Cycle.MONTHLY -> ChronoUnit.MONTHS to date.withDayOfMonth(1)
                Cycle.YEARLY -> ChronoUnit.YEARS to date
            }
        return generateSequence(date.plusDays(1)) { it.plusDays(1) }
            .take(FAR)
            .takeWhile { until == null || it <= until }
            .filter { cycle != Cycle.YEARLY || MonthDay.from(it) == MonthDay.from(date) }
            .firstOrNull { names(it) && unit.between(start, it) % every == 0L }
    }

    private fun names(day: LocalDate) =
        when {
            days.isNotEmpty() && day.dayOfWeek !in days -> false
            week != null -> week == day.weekOfMonth || week == -1 && day.isInLastWeek
            monthDay == -1 -> day.dayOfMonth == day.lengthOfMonth()
            else -> monthDay == null || monthDay == day.dayOfMonth
        }

    /** What the rule says, as Keep words it: "Every 2 weeks on Mon, Thu; until 1/22/2027". */
    fun words(resources: Resources): String {
        val end = buildString {
            if (until != null) append(resources.getString(R.string.repeat_until, until.numeric()))
            if (times > 0) append(resources.getQuantityString(R.plurals.repeat_times, times, times))
        }
        fun count(plural: Int, vararg more: Any) =
            resources.getQuantityString(plural, every, every, *more)
        val start =
            when (cycle) {
                Cycle.DAILY -> count(R.plurals.repeat_daily)
                Cycle.WEEKLY ->
                    when {
                        every == 1 && days.size == 7 -> count(R.plurals.repeat_daily)
                        every == 1 && days == workdays ->
                            resources.getString(R.string.repeat_weekdays)
                        else -> count(R.plurals.repeat_weekly, dayNames())
                    }
                Cycle.MONTHLY -> {
                    val day =
                        when {
                            week != null -> resources.nthDay(days.single(), week)
                            monthDay == -1 -> resources.getString(R.string.repeat_last_day)
                            else -> null
                        }
                    count(R.plurals.repeat_monthly) + if (day != null) " ($day)" else ""
                }
                Cycle.YEARLY -> count(R.plurals.repeat_yearly)
            }
        return start + end
    }

    private fun dayNames(): String {
        val style = if (days.size == 1) TextStyle.FULL else TextStyle.SHORT
        return inOrder().joinToString { it.getDisplayName(style, Locale.getDefault()) }
    }

    private fun inOrder() = days.sortedBy { it.sundayFirst }

    companion object {
        /** For how many days it is worth looking: February 29 can be eight years away. */
        private const val FAR = 3000
        private val compact = DateTimeFormatter.BASIC_ISO_DATE
        private val workdays = DayOfWeek.entries.take(5).toSet()
        private val known =
            setOf("FREQ", "INTERVAL", "UNTIL", "COUNT", "BYDAY", "BYMONTHDAY", "WKST")
        private val counted = Regex("([+-]?\\d+)?([A-Z]{2})")

        /** Reads [rule], or gives null when it says something the picker cannot. */
        fun parse(rule: String): Repeat? = runCatching { read(rule) }.getOrNull()

        private fun read(rule: String): Repeat? {
            val parts =
                rule
                    .uppercase()
                    .removePrefix("RRULE:")
                    .split(';')
                    .filter(String::isNotBlank)
                    .associate { it.substringBefore('=').trim() to it.substringAfter('=').trim() }
            if (!known.containsAll(parts.keys)) return null
            val cycle = Cycle.valueOf(parts.getValue("FREQ"))
            val days =
                parts["BYDAY"]?.split(',').orEmpty().map { counted.matchEntire(it)!!.groupValues }
            val weeks = days.mapNotNull { it[1].toIntOrNull() }
            val monthDay = parts["BYMONTHDAY"]?.toInt()
            val fits =
                when (cycle) {
                    Cycle.WEEKLY -> weeks.isEmpty() && monthDay == null
                    Cycle.MONTHLY ->
                        if (days.isEmpty()) monthDay == null || monthDay == -1 || monthDay in 1..31
                        else monthDay == null && days.size == 1 && weeks.singleOrNull() in nth
                    else -> days.isEmpty() && monthDay == null
                }
            if (!fits) return null
            return Repeat(
                cycle,
                parts["INTERVAL"]?.toInt()?.coerceAtLeast(1) ?: 1,
                days.map { day -> DayOfWeek.entries.first { it.name.startsWith(day[2]) } }.toSet(),
                weeks.singleOrNull(),
                monthDay,
                parts["UNTIL"]?.let { LocalDate.parse(it.take(8), compact) },
                parts["COUNT"]?.toInt() ?: 0,
            )
        }

        private val nth = setOf(1, 2, 3, 4, 5, -1)
    }
}

/** Which one of its month's days of the same name this is: 4 for the fourth Tuesday. */
internal val LocalDate.weekOfMonth
    get() = (dayOfMonth + 6) / 7

/** Whether the month has no other day of the same name after this one. */
internal val LocalDate.isInLastWeek
    get() = dayOfMonth + 7 > lengthOfMonth()

/** This day's place in a week that starts on Sunday, from 0. */
internal val DayOfWeek.sundayFirst
    get() = value % 7

/** This date in digits, as the device's language writes it. */
internal fun LocalDate.numeric(): String =
    DateUtils.formatDateTime(
        null,
        atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli(),
        DateUtils.FORMAT_NUMERIC_DATE,
    )

/** "on every second Tuesday". The fifth one of a month is its last. */
internal fun Resources.nthDay(day: DayOfWeek, week: Int): String {
    val names =
        when (day) {
            DayOfWeek.MONDAY -> R.array.repeat_mondays
            DayOfWeek.TUESDAY -> R.array.repeat_tuesdays
            DayOfWeek.WEDNESDAY -> R.array.repeat_wednesdays
            DayOfWeek.THURSDAY -> R.array.repeat_thursdays
            DayOfWeek.FRIDAY -> R.array.repeat_fridays
            DayOfWeek.SATURDAY -> R.array.repeat_saturdays
            DayOfWeek.SUNDAY -> R.array.repeat_sundays
        }
    return getStringArray(names)[(if (week == -1) 5 else week) - 1]
}
