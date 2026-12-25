package dev.openkeep.android

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import java.text.Normalizer
import java.util.Collections
import java.util.WeakHashMap
import org.json.JSONObject

/** How a kind of note shows on its search tile. */
internal class NoteType(@param:StringRes val name: Int, @param:DrawableRes val icon: Int)

/** Keep's note types, in the order of its tiles. */
internal val noteTypes =
    linkedMapOf(
        "is:reminder" to NoteType(R.string.reminders, R.drawable.board_notifications),
        "is:list" to NoteType(R.string.search_lists, R.drawable.board_list),
        "has:image" to NoteType(R.string.search_images, R.drawable.board_image),
        "has:audio" to NoteType(R.string.search_audio, R.drawable.board_voice),
        "has:drawing" to NoteType(R.string.search_drawings, R.drawable.board_drawing),
        "has:link" to NoteType(R.string.search_links, R.drawable.board_link),
    )

/** Keep's Things, in Keep's order (alphabetical by id). */
internal val thingTypes =
    linkedMapOf(
        "BOOKS" to NoteType(R.string.thing_books, R.drawable.board_book),
        "FOOD" to NoteType(R.string.thing_food, R.drawable.board_food),
        "MOVIES" to NoteType(R.string.thing_movies, R.drawable.board_movie),
        "MUSIC" to NoteType(R.string.thing_music, R.drawable.board_music),
        "PLACES" to NoteType(R.string.thing_places, R.drawable.board_place),
        "TRAVEL" to NoteType(R.string.thing_travel, R.drawable.board_flight),
        "TV" to NoteType(R.string.thing_tv, R.drawable.board_tv),
    )

internal fun JSONObject.hasFilter(filter: String): Boolean {
    val value = filter.substringAfter(':')
    return when {
        filter == "is:reminder" -> !isNull("reminder")
        filter == "is:list" -> optString("type") == "list"
        filter == "has:link" -> optBoolean("hasLinks")
        filter.startsWith("color:") -> optString("color") == value
        filter == "has:image" ->
            rows("attachments").any { it.optString("kind") == value || it.photo != null }
        filter.startsWith("has:") -> rows("attachments").any { it.optString("kind") == value }
        filter.startsWith("label:") -> value in ids()
        filter.startsWith("person:") -> rows("collaborators").any { it.optString("email") == value }
        filter.startsWith("thing:") -> value in things()
        else -> false
    }
}

/**
 * Every word of [query] has to begin a word of the note, and quotes hold a phrase together. As in
 * Keep a word that ends in a sign has to be there in full, and signs alone are nowhere.
 */
internal fun JSONObject.matchesQuery(query: String, labels: Map<String, String>): Boolean {
    if (query.isEmpty()) return true
    val phrases = quoted.findAll(query).map { it.groupValues[1].trim() }.toList()
    val words = query.replace(quoted, " ").replace('"', ' ').split(' ').filter { it.isNotEmpty() }
    val (operators, terms) = words.partition { it in noteTypes || operator.containsMatchIn(it) }
    if (!operators.all(::hasFilter)) return false
    if (terms.isEmpty() && phrases.isEmpty()) return operators.isNotEmpty()
    val tags = ids().map { labels[it].orEmpty() }
    val text = searchText.getOrPut(this) { ownWords().searchable() } + tags.searchable()
    // As in Keep a note's Things count by their names in English. They take long to find out.
    return (terms + phrases).all {
        it.isIn(text) || it.isIn(thingNames) && it.isIn(things().searchable())
    }
}

private fun String.isIn(text: String): Boolean {
    val words = folded()
    return words.isNotEmpty() && (if (wordEnd.containsMatchIn(this)) words else "$words ") in text
}

private val quoted = Regex("\"(.*?)\"")
private val operator = Regex("^(color|has|thing):.")
private val wordEnd = Regex("[\\p{L}\\p{N}\\p{Mn}]\\**$")
private val thingNames by lazy { Things.categories.searchable() }

/**
 * What each note says, ready to be searched. Notes are never changed in place, so the text stays
 * right for as long as the note is around.
 */
private val searchText = WeakHashMap<JSONObject, String>()

/** What each note is about, which takes far longer to find out than to look up. */
private val thingsOf = Collections.synchronizedMap(WeakHashMap<JSONObject, Set<String>>())

internal fun JSONObject.things() = thingsOf.getOrPut(this) { Things.classify(this) }

private fun JSONObject.ownWords() =
    listOf(optString("title"), plain()) +
        rows("items").map { it.optString("text") } +
        rows("attachments").map { if (it.isNull("text")) "" else it.optString("text") } +
        rows("linkPreviews").map { it.optString("url") + " " + it.optString("title", "") } +
        rows("collaborators").flatMap { listOf(it.optString("name"), it.optString("email")) }

/** The words of these texts for a phrase to be found in, which never goes on in the next text. */
private fun Collection<String>.searchable() = joinToString("") { it.folded() + " \n" }

/** The words of a text without accents or capitals, each after a space. */
internal fun String.folded() =
    Normalizer.normalize(this, Normalizer.Form.NFD)
        .replace(marks, "")
        .lowercase()
        .split(separators)
        .filter { it.isNotEmpty() }
        .joinToString("") { " $it" }

private val marks = Regex("\\p{Mn}+")
private val separators = Regex("[^\\p{L}\\p{N}]+")

/** What the search field says while [filter] narrows the search. */
@Composable
internal fun filterHint(
    filter: String,
    labels: Map<String, String>,
    notes: List<JSONObject>,
): String {
    noteTypes[filter]?.let {
        return stringResource(it.name)
    }
    val value = filter.substringAfter(':')
    val name =
        when (filter.substringBefore(':')) {
            "color" ->
                stringArrayResource(R.array.color_names)[colors.indexOf(value).coerceAtLeast(0)]
            "label" -> labels[value]
            "thing" -> thingTypes[value]?.let { stringResource(it.name) }
            else ->
                notes
                    .firstNotNullOfOrNull { note ->
                        note.rows("collaborators").firstOrNull { it.optString("email") == value }
                    }
                    ?.firstName()
        }
    return stringResource(R.string.search_within, name ?: value)
}

/** What a tile calls a person: the first name, or the address of somebody without a name. */
internal fun JSONObject.firstName() =
    optString("name").ifBlank { optString("email") }.substringBefore(' ')
