package dev.openkeep.android

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ReminderTest {
    private val zone = ZoneId.of("America/Sao_Paulo")
    private val now = LocalDateTime.of(2026, 12, 22, 14, 0)
    private val today = now.toLocalDate()
    private val hours = listOf(8, 13, 18).map { LocalTime.of(it, 0) }

    @Test
    fun startsThreeHoursFromNowAtTheNearestHalfHour() {
        fun start(hour: Int, minute: Int) =
            ReminderPlan.start(LocalDateTime.of(2026, 12, 22, hour, minute)).run { "$date $time" }
        assertEquals("2026-12-22 13:00", start(10, 14))
        assertEquals("2026-12-22 13:30", start(10, 15))
        assertEquals("2026-12-22 13:30", start(10, 44))
        assertEquals("2026-12-22 14:00", start(10, 45))
        assertEquals("2026-12-23 02:00", start(22, 50))
    }

    @Test
    fun aDayIsAheadUntilItIsOverAndAnHourUntilItComes() {
        assertTrue(ReminderPlan(today, null).isAhead(now))
        assertFalse(ReminderPlan(today.minusDays(1), null).isAhead(now))
        assertFalse(ReminderPlan(today, LocalTime.of(14, 0)).isAhead(now))
        assertTrue(ReminderPlan(today, LocalTime.of(14, 1)).isAhead(now))
    }

    @Test
    fun movedToTodayItTakesTheNextHourThatIsStillToCome() {
        val tomorrow = ReminderPlan(today.plusDays(1), hours.first())
        assertEquals(hours.last(), tomorrow.on(today, hours, now).time)
        assertNull("the whole day", tomorrow.on(today, hours, now.withHour(19)).time)
        assertEquals(hours.first(), tomorrow.on(today.plusDays(2), hours, now).time)
    }

    @Test
    fun aWholeDayRingsAtNineAndSurvivesATrip() {
        val saved = ReminderPlan(today, null).reminder(zone)
        assertEquals("2026-12-22T12:00:00Z", saved.getString("remindAt"))
        assertTrue(saved.isAllDay())
        val abroad = ReminderPlan.of(saved, ZoneId.of("Asia/Tokyo"))
        assertEquals(today, abroad.date)
        assertNull(abroad.time)
        // Snoozed to a later hour, it is no longer for the whole day.
        assertFalse(saved.put("snoozedUntil", "2026-12-22T20:00:00Z").isAllDay())
        assertEquals("2026-12-22T20:00:00Z", "${saved.due()}")
    }

    @Test
    fun itIsSavedOnTheFirstDayItsRuleNames() {
        val plan = ReminderPlan(today, LocalTime.of(18, 0), rule = "FREQ=WEEKLY;BYDAY=TH")
        val saved = plan.reminder(zone)
        assertEquals("2026-12-24T21:00:00Z", saved.getString("remindAt"))
        assertEquals("the day says it all", "FREQ=WEEKLY", saved.getString("rrule"))
        val daily = plan.copy(cycle = Cycle.DAILY).reminder(zone)
        assertEquals("2026-12-22T21:00:00Z", daily.getString("remindAt"))
        assertEquals("FREQ=DAILY", daily.getString("rrule"))
        assertTrue(ReminderPlan(today, null).reminder(zone).isNull("rrule"))
    }

    @Test
    fun aRuleNobodyHereCanReadIsKept() {
        val rule = "FREQ=YEARLY;BYMONTH=3;BYDAY=1SU"
        val saved = ReminderPlan(today, LocalTime.of(18, 0), rule = rule).reminder(zone)
        assertEquals(rule, saved.getString("rrule"))
        assertEquals(rule, ReminderPlan.of(saved, zone).rule)
    }

    @Test
    fun savingItUnchangedAsksForNothingNew() {
        val plan = ReminderPlan(LocalDate.of(2026, 12, 24), LocalTime.of(18, 0))
        val saved = plan.reminder(zone).put("done", false)
        // The server writes the same moment with fractions of a second.
        saved.put("remindAt", "2026-12-24T21:00:00.000Z")
        assertTrue(saved.asksFor(plan.reminder(zone)))
        assertFalse(saved.asksFor(plan.copy(time = null).reminder(zone)))
        assertFalse(saved.asksFor(plan.copy(cycle = Cycle.DAILY).reminder(zone)))
        assertFalse("done", saved.cloneNote().put("done", true).asksFor(plan.reminder(zone)))
        saved.put("snoozedUntil", "2026-12-25T21:00:00Z")
        assertFalse("snoozed", saved.asksFor(plan.reminder(zone)))
    }

    @Test
    fun oneThatWentOffAsksToBeSeenToUntilItIsComplete() {
        val reminder = obj("remindAt" to "2026-01-01T12:00:00Z", "done" to false)
        val note = newNote().put("reminder", reminder)
        assertTrue(note.hasFired())
        reminder.put("snoozedUntil", "2999-01-01T12:00:00Z")
        assertFalse("put off", note.hasFired())
        reminder.put("snoozedUntil", JSONObject.NULL)
        reminder.put("completedAt", JSONObject.NULL).put("done", true)
        assertTrue("it went off, but nobody has said that it is done", note.hasFired())
        reminder.put("completedAt", "2026-01-02T12:00:00Z")
        assertFalse(note.hasFired())
        reminder.remove("completedAt")
        assertTrue("an older server knows no more than that", reminder.isComplete())
        assertFalse(newNote().hasFired())
    }

    @Test
    fun whatWentOffShowsUntilItIsDone() {
        val daily = obj("remindAt" to "2026-12-23T21:00:00Z", "rrule" to "FREQ=DAILY")
        daily.put("rangAt", "2026-12-22T21:00:00Z").put("completedAt", JSONObject.NULL)
        assertEquals("2026-12-22T21:00:00Z", "${daily.due()}")
        assertTrue(newNote().put("reminder", daily).hasFired())
        val done = daily.completed(Instant.parse("2026-12-22T22:00:00Z"))
        assertEquals("the server has set the next time", "2026-12-23T21:00:00Z", "${done.due()}")
        assertFalse(done.isComplete())
    }

    @Test
    fun oneThatIsDoneGoesOnToItsNextTimeIfThereIsOne() {
        fun done(rule: Any, vararg more: Pair<String, Any>) =
            obj("remindAt" to "2026-12-22T21:00:00Z", "timezone" to "$zone", "rrule" to rule)
                .apply { for ((name, value) in more) put(name, value) }
                .completed(Instant.parse("2026-12-25T10:00:00Z"))
        val daily = done("FREQ=DAILY", "snoozedUntil" to "2026-12-24T12:00:00Z")
        assertEquals("2026-12-25T21:00:00Z", "${daily.due()}")
        assertFalse(daily.isComplete())
        assertTrue("it ends there", done("FREQ=DAILY;UNTIL=20261223T235959Z").isComplete())
        assertTrue("the server says so", done("FREQ=DAILY", "done" to true).isComplete())
        assertTrue(done(JSONObject.NULL).isComplete())
    }

    @Test
    fun theServerHearsWhetherItIsStillTheSameOne() {
        val base = obj("remindAt" to "2026-12-22T21:00:00Z", "rrule" to "FREQ=DAILY")
        val now = Instant.parse("2026-12-22T22:00:00Z")
        assertTrue(base.became(base.cloneNote()))
        assertTrue(base.became(base.completed(now)))
        assertTrue(base.became(base.snoozed(now)))
        assertTrue(base.became(base.completed(now).snoozed(now)))
        assertFalse(base.became(base.cloneNote().put("remindAt", "2026-12-23T21:00:00Z")))
        assertFalse(base.became(base.completed(now).put("rrule", "FREQ=WEEKLY")))
        assertFalse(base.became(base.cloneNote().put("allDay", true)))
    }

    @Test
    fun putOffItIsStillToCome() {
        val done = obj("remindAt" to "2026-12-22T21:00:00Z", "rrule" to JSONObject.NULL)
        val later = Instant.parse("2026-12-23T12:00:00Z")
        val snoozed = done.completed(later).snoozed(later)
        assertEquals(later, snoozed.due())
        assertFalse(snoozed.isComplete())
        assertTrue(snoozed.isNull("completedAt"))
    }

    @Test
    fun theTrashHidesAReminderWithoutLosingIt() {
        val note = newNote().put("reminder", ReminderPlan(today, null).reminder(zone))
        assertNotNull(note.shownReminder())
        note.put("trashedAt", "2026-12-22T12:00:00Z")
        assertNull(note.shownReminder())
        assertNotNull(note.reminder())
        assertNotNull(note.put("trashedAt", JSONObject.NULL).shownReminder())
    }
}
