package dev.openkeep.android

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

/**
 * These notes the way [fresh] has them. One that still reads the same remains the same object, and
 * so does the whole list if there is no news. What shows them then leaves them alone.
 */
internal fun List<JSONObject>.renewed(fresh: List<JSONObject>): List<JSONObject> {
    val known = associateBy { it.id }
    val next = fresh.map { note -> known[note.id]?.takeIf { "$it" == "$note" } ?: note }
    return if (size == next.size && next.all { it === known[it.id] }) this else next
}

fun JSONObject.ids() =
    optJSONArray("labelIds")?.run { List(length()) { getString(it) }.toSet() }.orEmpty()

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

/** Everybody who shares this note but its owner, by address. */
internal fun JSONObject.sharees() =
    rows("collaborators")
        .filter { it.optString("role") != "owner" }
        .associateBy { it.optString("email").lowercase() }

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
