package dev.openkeep.android

import android.content.Context
import android.content.res.Configuration
import androidx.test.platform.app.InstrumentationRegistry
import java.time.LocalDate
import java.time.LocalTime
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test

/** What the app says about notes and reminders, in each of its languages. */
class WordsTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val usual = Locale.getDefault()

    private fun speaking(tag: String): Context {
        val locale = Locale.forLanguageTag(tag)
        Locale.setDefault(locale)
        val configuration = Configuration(context.resources.configuration)
        configuration.setLocale(locale)
        return context.createConfigurationContext(configuration)
    }

    @After fun restore() = Locale.setDefault(usual)

    private val tuesday = LocalDate.of(2026, 12, 22)

    private fun Context.words(rule: String) = Repeat.parse(rule)!!.from(tuesday).words(resources)

    @Test
    fun rulesAreWordedAsKeepWordsThem() {
        val english = speaking("en-US")
        assertEquals("Daily", english.words("FREQ=DAILY"))
        assertEquals("Every 3 days; for 4 times", english.words("FREQ=DAILY;INTERVAL=3;COUNT=4"))
        assertEquals("Weekly on Tuesday", english.words("FREQ=WEEKLY"))
        assertEquals(
            "Every 2 weeks on Mon, Thu; until 1/22/2027",
            english.words("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,MO;UNTIL=20270122T235959Z"),
        )
        assertEquals(
            "Monthly (on the last day of the month)",
            english.words("FREQ=MONTHLY;BYMONTHDAY=-1"),
        )
        assertEquals("Monthly (on every second Tuesday)", english.words("FREQ=MONTHLY;BYDAY=2TU"))
    }

    @Test
    fun everyLanguageHasWordsForEveryRule() {
        for (language in listOf("en-US", "pt-BR", "es")) {
            val here = speaking(language)
            for (rule in
                listOf(
                    "FREQ=DAILY",
                    "FREQ=DAILY;INTERVAL=2;COUNT=1",
                    "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
                    "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU",
                    "FREQ=WEEKLY;INTERVAL=12;BYDAY=SA,SU;COUNT=30",
                    "FREQ=MONTHLY;INTERVAL=2;UNTIL=20271222T235959Z",
                    "FREQ=MONTHLY;BYDAY=1SU",
                    "FREQ=MONTHLY;BYDAY=-1FR",
                    "FREQ=YEARLY",
                    "FREQ=YEARLY;INTERVAL=5",
                )) {
                val words = here.words(rule)
                assertTrue("$language $rule", words.isNotBlank() && '%' !in words)
            }
        }
    }

    @Test
    fun aReminderForAWholeDayNamesNoTime() {
        val english = speaking("en-US")
        val day = LocalDate.now().plusDays(1)
        fun spoken(plan: ReminderPlan) =
            Due(english, plan.reminder().put("done", false)).spoken.replace('\u202f', ' ')
        assertEquals("Reminder: Tomorrow", spoken(ReminderPlan(day, null)))
        val evening = ReminderPlan(day, LocalTime.of(18, 0), Cycle.WEEKLY)
        assertEquals("Recurring reminder: Tomorrow, 6:00 PM", spoken(evening))
    }

    @Test
    fun aCardSaysThatItsNoteHasNoTextAndWhatItsBackgroundIs() {
        val english = speaking("en-US")
        val account = Account.temporary(english, "http://127.0.0.1:1")
        fun spoken(note: JSONObject) = english.spoken(note, account, emptyMap())
        assertEquals("Text note. Trip. Empty note. ", spoken(newNote().put("title", "Trip")))
        val list = newNote(list = true).put("title", "Trip")
        list.put("items", JSONArray().put(obj("text" to "bread")))
        assertEquals("List note. Trip. bread, Not Checked. ", spoken(list))
        assertEquals(
            "Text note. Empty note. Background Theme Groceries. ",
            spoken(newNote().put("background", "groceries")),
        )
        account.db.delete()
    }

    @Test
    fun aSentNoteHasABoxAndATabForEachItem() {
        fun item(text: String, checked: Boolean, indent: Int = 0) =
            obj("text" to text, "checked" to checked, "indent" to indent)
        val items = listOf(item("Bread", true), item("Fruit", false), item("Plums", false, 1))
        val note = newNote(true).put("items", JSONArray(items))
        assertEquals("[X] Bread\n[ ] Fruit\n\t[ ] Plums\n", note.sentText(checkedLast = false))
        assertEquals("[ ] Fruit\n\t[ ] Plums\n[X] Bread\n", note.sentText(checkedLast = true))
        note.put("bodyHtml", "<p>For <strong>Sunday</strong></p>")
        assertEquals("For Sunday\n[X] Bread", note.sentText(false).take(20))
        assertEquals("A\nB", newNote().put("bodyHtml", "<p>A</p><p>B</p>").sentText(false))
        assertEquals("", newNote().put("bodyHtml", "<p></p>").sentText(false))
    }

    @Test
    fun wordsAreFoundInTheArchiveAndOnlyATileReachesTheTrash() {
        fun note(id: String, body: String, day: Int) =
            newNote()
                .put("id", id)
                .put("bodyHtml", "<p>$body</p>")
                .put("updatedAt", "2026-12-0${day}T00:00:00Z")
        val notes =
            listOf(
                note("old", "Pão de queijo", 1),
                note("new", "pao caseiro", 2),
                note("archived", "Pães", 3).put("archived", true),
                note("trashed", "pão", 4).put("trashedAt", "2026-12-05T00:00:00Z"),
                note("template", "pão", 5).put("isTemplate", true),
                note("other", "Suco", 6),
            )
        fun found(query: String, section: Int = R.string.notes, tile: String = "") =
            notes.found(BoardPlace(section), query, tile, emptyMap()).map { part ->
                part.title to part.notes.map { it.id }
            }
        val live = listOf(null to listOf("new", "old"), R.string.archive to listOf("archived"))
        assertEquals(live, found("pã"))
        assertEquals(live, found("pã", tile = "color:default"))
        assertEquals(
            listOf(
                null to listOf("other", "new", "old"),
                R.string.archive to listOf("archived"),
                R.string.trash to listOf("trashed"),
            ),
            found("", tile = "color:default"),
        )
        assertEquals(listOf(null to listOf("old")), found("queijo \"pão de\""))
        assertEquals(listOf(null to listOf("template")), found("pão", R.string.templates))
        assertEquals(emptyList<Any>(), found("  "))
    }

    @Test
    fun aSearchReadsItsWordsTheWayKeepDoes() {
        val link = obj("url" to "https://bakery.example/", "title" to "Tins")
        val note =
            newNote()
                .put("title", "Cake for Ann")
                .put("bodyHtml", "<p>three lemons.</p><p>two eggs</p>")
                .put("labelIds", JSONArray(listOf("l")))
                .put("linkPreviews", JSONArray(listOf(link)))
        fun finds(query: String) = note.matchesQuery(query, mapOf("l" to "Weekend"))
        for (query in
            listOf("", "lem", "LEMONS", "lemons ", "lem*", "lemons.", "eggs cake", "week") +
                listOf("\"two eg\"", "\"lemons two\"", "bakery tins")) assertTrue(
            query,
            finds(query),
        )
        for (query in
            listOf(" ", "-", "\"\"", "\" \"", "cake -", "lem.", "lem_", "emons", "has:nothing") +
                listOf("\"ann three\"", "\"eggs weekend\"")) assertFalse(query, finds(query))
    }

    @Test
    fun aSearchKnowsWhatANoteIsAbout() {
        Things.load(context.assets.open("things-lexicon.json").bufferedReader().readText())
        val note = newNote().put("bodyHtml", "<p>flight booked, hotel reserved</p>")
        fun finds(query: String) = note.matchesQuery(query, emptyMap())
        for (query in listOf("travel", "tra", "hotel travel")) assertTrue(query, finds(query))
        for (query in listOf("books", "travels", "ravel")) assertFalse(query, finds(query))
    }
}
