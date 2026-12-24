package dev.openkeep.android

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.TimeUnit
import org.json.JSONObject

fun JSONObject.reminder(): JSONObject? = optJSONObject("reminder")

/** The reminder a note shows. In the trash it keeps its own, silent and out of sight. */
fun JSONObject.shownReminder() = reminder()?.takeIf { isNull("trashedAt") }

/** All that decides whether and when a reminder of this note goes off. */
internal fun JSONObject.bell() = shownReminder()?.toString().takeUnless { optBoolean("purge") }

/** The time under [name], if there is one. */
internal fun JSONObject.instant(name: String): Instant? =
    if (isNull(name)) null else Instant.parse(getString(name))

/** When this reminder is set to go off: at the time it was snoozed to or else at its own. */
internal fun JSONObject.alarm(): Instant =
    instant("snoozedUntil") ?: Instant.parse(getString("remindAt"))

/**
 * The time this reminder shows: the one it went off at, for as long as that is still to be done.
 */
fun JSONObject.due(): Instant = instant("rangAt") ?: alarm()

/** Whether the note's reminder went off and nobody has said yet that it is done. */
fun JSONObject.hasFired(): Boolean {
    val reminder = shownReminder() ?: return false
    return !reminder.isComplete() && reminder.due() < Instant.now()
}

/** Whether what this reminder is for is done. All that older servers tell is that it went off. */
fun JSONObject.isComplete() = optBoolean("done") && !(has("completedAt") && isNull("completedAt"))

/** Whether it is for a whole day. Snoozed to a later hour, it is not. */
fun JSONObject.isAllDay() = optBoolean("allDay") && isNull("snoozedUntil")

/** The time zone this reminder was made in. */
internal fun JSONObject.zone(): ZoneId =
    runCatching { ZoneId.of(getString("timezone")) }.getOrElse { ZoneId.systemDefault() }

/** The day that [time] is on where this reminder was made. */
internal fun JSONObject.dayOf(time: Instant): LocalDate = time.atZone(zone()).toLocalDate()

/** When this reminder is over, for its chip: at its time or else once the whole day is. */
internal fun JSONObject.over(): Instant =
    if (!isAllDay()) due()
    else dayOf(due()).plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant()

private fun JSONObject.rule() =
    listOf(
        optString("timezone"),
        if (isNull("rrule")) null else getString("rrule"),
        optBoolean("allDay"),
    )

/** Whether [other] was set to the same time as this reminder. */
fun JSONObject.repeats(other: JSONObject) =
    instant("remindAt") == other.instant("remindAt") && rule() == other.rule()

/**
 * Whether [other] is this reminder, but for what has become of it since. One that was done for a
 * time has gone on to its next.
 */
internal fun JSONObject.became(other: JSONObject) =
    repeats(other) || other.goesOn() && !other.isNull("completedAt") && rule() == other.rule()

/** Whether [other] asks for what this reminder, still to come, asks for already. */
fun JSONObject.asksFor(other: JSONObject) =
    isNull("snoozedUntil") && !optBoolean("done") && repeats(other)

/** This reminder put off until [time]. One that repeats does so for this once. */
internal fun JSONObject.snoozed(time: Instant): JSONObject =
    JSONObject(toString()).apply {
        put("snoozedUntil", time.toString()).put("rangAt", JSONObject.NULL)
        if (optBoolean("done")) put("done", false).put("completedAt", JSONObject.NULL)
    }

/**
 * This reminder once what it is for is done, [now]. As in the reference, one that repeats goes on
 * to its next time at once.
 */
internal fun JSONObject.completed(now: Instant = Instant.now()): JSONObject {
    val own = Instant.parse(getString("remindAt"))
    val next =
        when {
            !goesOn() -> null
            own > now -> own
            else -> after(own).firstOrNull { it > now }
        }
    return JSONObject(toString()).apply {
        put("completedAt", now.toString())
        if (next == null) put("done", true)
        else {
            put("remindAt", next.toString())
            for (name in listOf("snoozedUntil", "rangAt")) put(name, JSONObject.NULL)
        }
    }
}

/**
 * Whether the server, which has the reminder this way, has yet to find out that it is completed as
 * it is [here]. An older one cannot be told and takes up to a minute.
 */
internal fun JSONObject.lagsBehind(here: JSONObject): Boolean {
    val done = here.instant("completedAt") ?: return false
    return !has("completedAt") && !optBoolean("done") && alarm() <= done
}

/** Whether this reminder will go off again after the next time. */
private fun JSONObject.goesOn() = !isNull("rrule") && !optBoolean("done")

/** The times after [time], one of its own, that this reminder goes off at by its rule. */
private fun JSONObject.after(time: Instant): Sequence<Instant> {
    val start = time.atZone(zone())
    val day = start.toLocalDate()
    val rule = Repeat.parse(getString("rrule"))?.from(day) ?: return emptySequence()
    return generateSequence(rule.next(day), rule::next).map {
        it.atTime(start.toLocalTime()).atZone(start.zone).toInstant()
    }
}

/** Where the reminder of a note stands: when it [last] went off and when it does [next]. */
internal class Standing(val last: Instant?, val next: Instant?, val complete: Boolean)

/**
 * Where the note's reminder stands at [now], or null if it has none to tell of. Here it went off
 * [before], which older servers do not tell.
 */
internal fun JSONObject.ringing(now: Instant, before: Instant? = null): Standing? {
    val reminder = shownReminder() ?: return null
    if (optBoolean("purge")) return null
    val set = reminder.alarm()
    val goesOn = reminder.goesOn()
    val rang =
        if (reminder.has("rangAt")) reminder.instant("rangAt")
        // It is the same one as then if the rule leads from there to where it is set to go off now.
        else before?.takeIf { goesOn && reminder.after(it).firstOrNull { at -> at >= set } == set }
    // How often it still does when that is a matter of number only the server can tell.
    val more =
        if (goesOn && Repeat.parse(reminder.getString("rrule"))?.times == 0)
            reminder.after(Instant.parse(reminder.getString("remindAt"))).dropWhile { it <= set }
        else emptySequence()
    var last = rang
    var next: Instant? = null
    for (time in sequenceOf(set) + more) {
        next = time.takeIf { it > now }
        if (next != null) break
        last = time
    }
    val done = reminder.instant("completedAt")
    val complete = done != null && (!goesOn || last == null || last <= done)
    return Standing(last, next.takeIf { goesOn || !complete }, complete)
}

private val DAY = TimeUnit.DAYS.toMillis(1)

/** For how long there is still talk of a reminder that nobody has seen to. */
private val OLD = 14 * DAY

/**
 * That a reminder went off here for the time [at]. The user was [told] so then and is again every
 * day until it is [seen]. The times are in milliseconds.
 */
internal data class Ring(val at: Long, val told: Long, val seen: Boolean) {
    val again
        get() = (told + DAY).takeIf { !seen && it < at + OLD }
}

/** What becomes of this at [now], when the reminder stands at [due]. */
internal fun Ring?.at(now: Long, due: Standing): Ring? {
    val last = due.last?.toEpochMilli()
    return when {
        last == null || now - last > OLD -> null
        this?.at != last -> Ring(last, now, due.complete)
        due.complete -> copy(seen = true)
        again?.let { it <= now } == true -> copy(told = now)
        else -> this
    }
}
