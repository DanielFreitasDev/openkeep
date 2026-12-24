package dev.openkeep.android

import java.time.Instant
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** When reminders go off, as Google Calendar does it for Keep. */
class AlarmsTest {
    private val set = Instant.parse("2026-12-22T21:00:00Z")
    private val day = TimeUnit.DAYS.toMillis(1)

    private fun note(vararg more: Pair<String, Any?>) =
        newNote()
            .put(
                "reminder",
                obj(
                        "remindAt" to "$set",
                        "timezone" to "America/Sao_Paulo",
                        "done" to false,
                        "snoozedUntil" to JSONObject.NULL,
                    )
                    .apply { for ((name, value) in more) put(name, value) },
            )

    private fun JSONObject.at(time: String, before: Instant? = null) =
        ringing(Instant.parse(time), before)

    @Test
    fun goesOffAtItsTimeAndNotBefore() {
        val before = note().at("2026-12-22T20:59:59Z")!!
        assertNull(before.last)
        assertEquals(set, before.next)
        val after = note().at("2026-12-22T21:00:00Z")!!
        assertEquals(set, after.last)
        assertNull(after.next)
    }

    @Test
    fun aNoteInTheTrashOrOnItsWayOutKeepsQuiet() {
        val later = "2026-12-23T00:00:00Z"
        assertNull(newNote().at(later))
        assertNull(note().put("trashedAt", later).at(later))
        assertNull(note().put("purge", true).at(later))
    }

    @Test
    fun aRepeatingOneGoesOnWithoutWordFromTheServer() {
        val daily = note("rrule" to "FREQ=DAILY")
        val standing = daily.at("2026-12-25T10:00:00Z")!!
        assertEquals("2026-12-24T21:00:00Z", "${standing.last}")
        assertEquals("2026-12-25T21:00:00Z", "${standing.next}")
        // The last day counts by the clock of the reminder's own time zone.
        val ending =
            note("rrule" to "FREQ=DAILY;UNTIL=20261223T235959Z").at("2026-12-25T10:00:00Z")!!
        assertEquals("2026-12-23T21:00:00Z", "${ending.last}")
        assertNull(ending.next)
    }

    @Test
    fun howOftenItGoesOffIsTheServersToCount() {
        val thrice = note("rrule" to "FREQ=DAILY;COUNT=3")
        assertNull(thrice.at("2026-12-25T10:00:00Z")!!.next)
        assertEquals(set, thrice.at("2026-12-25T10:00:00Z")!!.last)
    }

    @Test
    fun putOffItSkipsWhatItsRuleNamesUntilThen() {
        val snoozed = note("rrule" to "FREQ=DAILY", "snoozedUntil" to "2026-12-24T12:00:00Z")
        val standing = snoozed.at("2026-12-23T22:00:00Z")!!
        assertNull(standing.last)
        assertEquals("2026-12-24T12:00:00Z", "${standing.next}")
        assertEquals("2026-12-24T21:00:00Z", "${snoozed.at("2026-12-24T13:00:00Z")!!.next}")
    }

    @Test
    fun whatIsDoneIsLeftAtThat() {
        val done = note("done" to true, "completedAt" to "2026-12-22T21:05:00Z")
        assertTrue(done.at("2026-12-22T22:00:00Z")!!.complete)
        // An older server only says that it went off, which is no reason to keep quiet about it.
        val fired = note("done" to true).at("2026-12-22T22:00:00Z")!!
        assertEquals(set, fired.last)
        assertFalse(fired.complete)
        val early = note("completedAt" to "2026-12-22T12:00:00Z").at("2026-12-22T13:00:00Z")!!
        assertNull("done before its time", early.next)
    }

    @Test
    fun aRepeatingOneThatIsDoneForThisTimeGoesOffTheNext() {
        val daily = note("rrule" to "FREQ=DAILY")
        daily.put("reminder", daily.reminder()!!.completed(set.plusSeconds(300)))
        assertNull(daily.at("2026-12-22T22:00:00Z", set)!!.last)
        assertEquals("2026-12-23T21:00:00Z", "${daily.at("2026-12-22T22:00:00Z")!!.next}")
        assertFalse(daily.at("2026-12-23T22:00:00Z")!!.complete)
        // The older server has gone on by itself and does not know what became of the last time.
        daily.reminder()!!.remove("rangAt")
        assertTrue(daily.at("2026-12-22T22:00:00Z", set)!!.complete)
    }

    @Test
    fun anOlderServerLagsBehindUntilItFindsOutThatOneWentOff() {
        fun there(vararg state: Pair<String, Any?>) =
            note("rrule" to "FREQ=DAILY", *state).reminder()!!
        val here = there().completed(set.plusSeconds(20))
        assertTrue(there().lagsBehind(here))
        assertFalse("nothing is completed here", there().lagsBehind(there()))
        assertFalse("it has gone on", there("remindAt" to "2026-12-23T21:00:00Z").lagsBehind(here))
        assertFalse(
            "it goes off once more",
            there("snoozedUntil" to "2026-12-22T22:00:00Z").lagsBehind(here),
        )
        assertFalse("it can be told", there("completedAt" to JSONObject.NULL).lagsBehind(here))
    }

    @Test
    fun theServerTellsOfTheTimeThatCameOrTheDeviceKnowsIt() {
        val next = "2026-12-23T21:00:00Z"
        val now = "2026-12-22T21:01:00Z"
        val told = note("rrule" to "FREQ=DAILY", "remindAt" to next, "rangAt" to "$set")
        assertEquals(set, told.at(now)!!.last)
        val untold = note("rrule" to "FREQ=DAILY", "remindAt" to next)
        assertNull(untold.at(now)!!.last)
        assertEquals("it moved on by its rule", set, untold.at(now, set)!!.last)
        val moved = note("rrule" to "FREQ=DAILY", "remindAt" to "2026-12-23T12:00:00Z")
        assertNull("somebody set it to another time", moved.at(now, set)!!.last)
        told.reminder()!!.put("rangAt", JSONObject.NULL)
        assertNull("somebody saw to it", told.at(now, set)!!.last)
    }

    @Test
    fun itTellsAgainEveryDayUntilSomebodyHasSeenIt() {
        val at = set.toEpochMilli()
        val standing = Standing(set, null, false)
        val first = (null as Ring?).at(at + 5, standing)!!
        assertEquals(Ring(at, at + 5, false), first)
        assertEquals(at + 5 + day, first.again)
        assertSame("nothing new", first, first.at(at + day, standing))
        val second = first.at(at + day + 5, standing)!!
        assertEquals(at + day + 5, second.told)
        assertNull("after two weeks it lets go", first.at(at + 14 * day + 1, standing))
        val seen = second.copy(seen = true)
        assertNull(seen.again)
        assertSame(seen, seen.at(at + 5 * day, standing))
        assertTrue(first.at(at + 10, Standing(set, null, true))!!.seen)
    }

    @Test
    fun theNextTimeIsNewsEvenIfTheLastOneWasSeen() {
        val seen = Ring(set.toEpochMilli(), set.toEpochMilli(), true)
        val tomorrow = set.plusMillis(day)
        val next = seen.at(tomorrow.toEpochMilli(), Standing(tomorrow, null, false))!!
        assertFalse(next.seen)
        assertEquals(tomorrow.toEpochMilli(), next.at)
        assertNull(
            "set to another time",
            seen.at(set.toEpochMilli(), Standing(null, tomorrow, false)),
        )
    }
}
