package dev.openkeep.android

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

fun obj(vararg pairs: Pair<String, Any?>) =
    JSONObject().apply { pairs.forEach { put(it.first, it.second) } }

fun JSONObject.cloneNote() = JSONObject(toString())

val JSONObject.id: String
    get() = getString("id")

fun JSONObject.rows(key: String) = optJSONArray(key)?.entriesList().orEmpty()

fun JSONArray.entriesList() = List(length()) { getJSONObject(it) }

fun JSONObject.ids() =
    optJSONArray("labelIds")?.run { List(length()) { getString(it) }.toSet() }.orEmpty()

fun JSONObject.reminder(): JSONObject? = optJSONObject("reminder")

/** The reminder a note shows. In the trash it keeps its own, silent and out of sight. */
fun JSONObject.shownReminder() = reminder()?.takeIf { isNull("trashedAt") }

/** When this reminder is due: the time it was snoozed to or else its own. */
fun JSONObject.due(): String = getString(if (isNull("snoozedUntil")) "remindAt" else "snoozedUntil")

/** Whether the note's reminder went off and nobody has said yet that it is done. */
fun JSONObject.hasFired(): Boolean {
    val reminder = shownReminder() ?: return false
    return !reminder.isComplete() && Instant.parse(reminder.due()) < Instant.now()
}

/** Whether what this reminder is for is done. All that older servers tell is that it went off. */
fun JSONObject.isComplete() = if (has("completedAt")) !isNull("completedAt") else optBoolean("done")

/** What this reminder was set to. */
private fun JSONObject.wish() =
    listOf(
        Instant.parse(getString("remindAt")),
        optString("timezone"),
        if (isNull("rrule")) null else getString("rrule"),
        optBoolean("allDay"),
    )

/** Whether [other] was set to the same time as this reminder. */
fun JSONObject.repeats(other: JSONObject) = wish() == other.wish()

/** Whether [other] asks for what this reminder, still to come, asks for already. */
fun JSONObject.asksFor(other: JSONObject) =
    isNull("snoozedUntil") && !optBoolean("done") && repeats(other)

/** Whether it is for a whole day. Snoozed to a later hour, it is not. */
fun JSONObject.isAllDay() = optBoolean("allDay") && isNull("snoozedUntil")

/** The day of this reminder in the time zone it was made in. */
fun JSONObject.day(): LocalDate {
    val zone = runCatching { ZoneId.of(getString("timezone")) }.getOrElse { ZoneId.systemDefault() }
    return Instant.parse(getString("remindAt")).atZone(zone).toLocalDate()
}

fun newNote(list: Boolean = false) =
    obj(
        "id" to UUID.randomUUID().toString(),
        "type" to if (list) "list" else "text",
        "title" to "",
        "bodyHtml" to "",
        "items" to JSONArray(),
        "labelIds" to JSONArray(),
        "attachments" to JSONArray(),
        "collaborators" to JSONArray(),
        "role" to "owner",
        "pinned" to false,
        "archived" to false,
        "color" to "default",
        "background" to "none",
    )

private val blankMarkup = Regex("</?(?:p|br)\\b[^>]*>|&nbsp;|\\s", RegexOption.IGNORE_CASE)

/** Whether the body holds text, which a list can also have above its items. */
fun JSONObject.hasText() = optString("bodyHtml").replace(blankMarkup, "").isNotEmpty()

/** Nothing in it worth keeping. Keep discards such a note when its editor closes. */
fun JSONObject.isBlankNote() =
    !optBoolean("locked") &&
        optString("title").isBlank() &&
        !hasText() &&
        rows("items").all { it.optString("text").isBlank() } &&
        rows("attachments").isEmpty() &&
        isNull("reminder") &&
        ids().isEmpty() &&
        rows("collaborators").size <= 1

// Keep in lockstep with packages/shared/src/lib/content-hash.ts, including UTF-16 indexing.
fun contentHash(text: String): String {
    var a = 0x811c9dc5.toInt()
    var b = 0x01000193 xor text.length
    for (char in text) {
        a = (a xor char.code) * 0x01000193
        b = (b xor char.code) * 0x5bd1e995
        b = b xor (b ushr 15)
    }
    return "%08x%08x".format(a, b)
}

fun JSONObject.delta(base: JSONObject, vararg fields: String) =
    JSONObject().also {
        for (field in fields) if (has(field) && opt(field) != base.opt(field))
            it.put(field, get(field))
    }

fun contentPatch(base: JSONObject, next: JSONObject): JSONObject {
    val patch = next.delta(base, "title", "bodyHtml")
    if (patch.length() == 0) return patch
    val hashes = JSONObject()
    val texts = JSONObject()
    for (field in patch.keys()) {
        val original = base.optString(field)
        hashes.put(field, contentHash(original))
        texts.put(field, original)
    }
    return patch.put("base", hashes).put("baseText", texts)
}
