package dev.openkeep.android

import java.time.DayOfWeek
import java.time.LocalDate
import org.junit.Assert.*
import org.junit.Test

/** The rules of Keep's repeat picker, as the server and the web app write them. */
class RepeatTest {
    private val tuesday = LocalDate.of(2026, 12, 22)

    @Test
    fun readsAndWritesWhatThePickerCanSay() {
        for (rule in
            listOf(
                "FREQ=DAILY;INTERVAL=3",
                "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH",
                "FREQ=WEEKLY;BYDAY=SU,SA",
                "FREQ=WEEKLY;UNTIL=20270122T235959Z;BYDAY=FR",
                "FREQ=MONTHLY;COUNT=5;BYDAY=2TU",
                "FREQ=MONTHLY;BYDAY=-1FR",
                "FREQ=MONTHLY;BYMONTHDAY=-1",
                "FREQ=YEARLY;COUNT=3",
            )) assertEquals(rule, Repeat.parse(rule)!!.rule(tuesday))
    }

    @Test
    fun saysNoMoreThanTheDayItStartsOnLeavesOpen() {
        fun short(rule: String) = Repeat.parse(rule)!!.rule(tuesday)
        assertEquals("FREQ=WEEKLY", short("RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU;WKST=SU"))
        assertEquals("FREQ=MONTHLY", short("FREQ=MONTHLY;BYMONTHDAY=22"))
        assertEquals("FREQ=MONTHLY;BYMONTHDAY=21", short("FREQ=MONTHLY;BYMONTHDAY=21"))
    }

    @Test
    fun leavesAloneWhatThePickerCannotSay() {
        for (rule in
            listOf(
                "FREQ=HOURLY",
                "FREQ=DAILY;BYDAY=MO",
                "FREQ=WEEKLY;BYDAY=2MO",
                "FREQ=MONTHLY;BYDAY=MO,TU",
                "FREQ=MONTHLY;BYMONTHDAY=1,15",
                "FREQ=YEARLY;BYMONTH=3",
                "every other day",
                "",
            )) assertNull(rule, Repeat.parse(rule))
    }

    @Test
    fun startsOnTheFirstDayTheRuleNames() {
        fun first(rule: String, date: LocalDate = tuesday) =
            Repeat.parse(rule)!!.from(date).first(date).toString()
        assertEquals("2026-12-22", first("FREQ=DAILY"))
        assertEquals("2026-12-22", first("FREQ=WEEKLY"))
        assertEquals("2026-12-24", first("FREQ=WEEKLY;BYDAY=MO,TH"))
        assertEquals("2027-01-12", first("FREQ=MONTHLY;BYDAY=2TU"))
        assertEquals("2026-12-25", first("FREQ=MONTHLY;BYDAY=-1FR"))
        assertEquals("2026-12-31", first("FREQ=MONTHLY;BYMONTHDAY=-1"))
        assertEquals("2027-03-31", first("FREQ=MONTHLY;BYMONTHDAY=31", LocalDate.of(2027, 2, 1)))
    }

    @Test
    fun theFormGivesBackTheRuleItWasOpenedOn() {
        for (rule in
            listOf(
                "FREQ=DAILY;INTERVAL=3",
                "FREQ=WEEKLY;BYDAY=MO,TH",
                "FREQ=MONTHLY;BYMONTHDAY=-1",
                "FREQ=YEARLY;UNTIL=20291222T235959Z",
                "FREQ=DAILY;COUNT=4",
            )) {
            val form = RepeatForm.of(Repeat.parse(rule)!!, tuesday)
            assertTrue(form.isWhole)
            assertEquals(rule, form.repeat(tuesday)!!.rule(tuesday))
            assertNull(form.copy(on = false).repeat(tuesday))
        }
    }

    @Test
    fun theFormMeansTheDayTheReminderStartsOn() {
        val monthly = RepeatForm.of(Repeat(Cycle.MONTHLY), tuesday)
        val weekday = monthly.copy(month = RepeatForm.Month.SAME_WEEKDAY)
        fun rule(form: RepeatForm, date: LocalDate) = form.repeat(date)!!.rule(date)
        assertEquals("FREQ=MONTHLY", rule(monthly, tuesday))
        assertEquals("FREQ=MONTHLY;BYDAY=4TU", rule(weekday, tuesday))
        assertEquals(
            "the last of its month",
            "FREQ=MONTHLY;BYDAY=-1TU",
            rule(weekday, tuesday.plusDays(7)),
        )
        val weekly = RepeatForm.of(Repeat(Cycle.WEEKLY), tuesday)
        assertEquals(setOf(DayOfWeek.TUESDAY), weekly.days)
        assertFalse("no day left", weekly.copy(days = emptySet()).isWhole)
    }

    @Test
    fun findsTheNextDayTheRuleNames() {
        fun days(rule: String, date: LocalDate = tuesday): String {
            val repeat = Repeat.parse(rule)!!.from(date)
            return generateSequence(repeat.next(date), repeat::next).take(3).joinToString(" ")
        }
        assertEquals("2026-12-25 2026-12-28 2026-12-31", days("FREQ=DAILY;INTERVAL=3"))
        assertEquals("2026-12-29 2027-01-05 2027-01-12", days("FREQ=WEEKLY"))
        // Two weeks on, counted from Monday to Sunday.
        val pairs = "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU"
        assertEquals("2026-12-27 2027-01-05 2027-01-10", days(pairs))
        assertEquals("2027-01-22 2027-02-22 2027-03-22", days("FREQ=MONTHLY"))
        val last = LocalDate.of(2026, 12, 31)
        assertEquals("2027-01-31 2027-03-31 2027-05-31", days("FREQ=MONTHLY", last))
        val fridays = "FREQ=MONTHLY;INTERVAL=2;BYDAY=-1FR"
        assertEquals("2027-02-26 2027-04-30 2027-06-25", days(fridays, LocalDate.of(2026, 12, 25)))
        assertEquals(
            "2028-02-29 2032-02-29 2036-02-29",
            days("FREQ=YEARLY", LocalDate.of(2024, 2, 29)),
        )
        assertEquals("2026-12-23", days("FREQ=DAILY;UNTIL=20261223T235959Z"))
    }
}
