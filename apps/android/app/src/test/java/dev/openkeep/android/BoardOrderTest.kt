package dev.openkeep.android

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** Which notes each screen of the board shows, and in which order. */
class BoardOrderTest {
    private fun note(title: String, vararg more: Pair<String, Any?>) =
        newNote().put("id", title).put("title", title).also { note ->
            for ((key, value) in more) note.put(key, value)
        }

    private fun reminder(at: String, done: Boolean = false) =
        obj("remindAt" to at, "timezone" to "UTC", "done" to done)

    private fun List<JSONObject>.on(
        section: Int,
        order: Int = NoteOrder.CUSTOM,
        ascending: Boolean = false,
        label: String = "",
    ) =
        listed(BoardPlace(section, label), order, ascending).map { part ->
            part.title to part.notes.map { it.id }
        }

    @Test
    fun pinnedNotesComeFirstUnderAHeadingOfTheirOwn() {
        val notes =
            listOf(
                note("b", "position" to "a2"),
                note("a", "position" to "a1"),
                note("archived", "position" to "a0", "archived" to true),
                note("trashed", "position" to "a0", "trashedAt" to "2026-12-22T12:00:00Z"),
                note("template", "position" to "a0", "isTemplate" to true),
            )
        assertEquals(listOf(null to listOf("a", "b")), notes.on(R.string.notes))
        notes.first().put("pinned", true)
        assertEquals(
            listOf(R.string.pinned to listOf("b"), R.string.others to listOf("a")),
            notes.on(R.string.notes),
        )
        notes[1].put("pinned", true)
        assertEquals(listOf(R.string.pinned to listOf("a", "b")), notes.on(R.string.notes))
    }

    @Test
    fun theChosenOrderCountsOnNotesOnly() {
        fun edited(id: String, day: Int, created: Int) =
            note(
                id,
                "position" to "a$created",
                "updatedAt" to "2026-12-0${day}T00:00:00Z",
                "createdAt" to "2026-11-0${created}T00:00:00Z",
            )
        val notes = listOf(edited("Éa", 1, 3), edited("eb", 3, 2), edited("a", 2, 1))
        fun ids(order: Int, ascending: Boolean = false) =
            notes.on(R.string.notes, order, ascending).single().second.joinToString(" ")
        assertEquals("a eb Éa", ids(NoteOrder.CUSTOM))
        assertEquals("a eb Éa", ids(NoteOrder.CUSTOM, true))
        assertEquals("eb a Éa", ids(NoteOrder.EDITED))
        assertEquals("Éa a eb", ids(NoteOrder.EDITED, true))
        assertEquals("Éa eb a", ids(NoteOrder.CREATED))
        assertEquals("a Éa eb", ids(NoteOrder.TITLE, true))
        for (note in notes) note.put("archived", true)
        val archive = notes.on(R.string.archive, NoteOrder.EDITED).single().second
        assertEquals("a eb Éa", archive.joinToString(" "))
        for (note in notes) note.put("trashedAt", "2026-12-22T12:00:00Z")
        val trash = notes.on(R.string.trash, NoteOrder.TITLE, true).single().second
        assertEquals("eb a Éa", trash.joinToString(" "))
    }

    @Test
    fun remindersShowWhatIsStillScheduledSoonestFirst() {
        val snoozed = reminder("2026-12-20T00:00:00Z").put("snoozedUntil", "2026-12-26T00:00:00Z")
        val notes =
            listOf(
                note("later", "reminder" to reminder("2026-12-25T00:00:00Z")),
                note("snoozed", "reminder" to snoozed),
                note("done", "reminder" to reminder("2026-12-01T00:00:00Z", done = true)),
                note("none"),
                note("archived", "archived" to true, "reminder" to reminder("2026-12-24T00:00:00Z")),
            )
        assertEquals(
            listOf(null to listOf("archived", "later", "snoozed")),
            notes.on(R.string.reminders),
        )
    }

    @Test
    fun aLabelShowsItsArchivedNotesLast() {
        val tagged = JSONArray().put("home")
        val notes =
            listOf(
                note("archived", "labelIds" to tagged, "archived" to true),
                note("pinned", "labelIds" to tagged, "pinned" to true),
                note("plain", "labelIds" to tagged),
                note("other"),
            )
        assertEquals(
            listOf(
                R.string.pinned to listOf("pinned"),
                R.string.others to listOf("plain"),
                R.string.archive to listOf("archived"),
            ),
            notes.on(R.string.labels, label = "home"),
        )
        assertEquals(emptyList<Any>(), notes.on(R.string.labels, label = "gone"))
    }

    /** Taken from `positionBefore` in packages/shared/src/lib/fractional.ts. */
    @Test
    fun thePlaceAboveIsTheOneThatTheServerWouldGive() {
        val expected =
            mapOf(
                null to "a0",
                "a0" to "Zz",
                "a5" to "a4",
                "a5V" to "a5",
                "b00" to "az",
                "b10" to "b0z",
                "bz0V" to "bz0",
                "c000" to "bzz",
                "Zz" to "Zy",
                "Z0" to "Yzz",
                "Yz0" to "Yyz",
                "Y00" to "Xzzz",
            )
        assertEquals(expected, expected.mapValues { (first, _) -> positionBefore(first) })
        var place = positionBefore(null)
        repeat(4000) { place = positionBefore(place).also { assertTrue(it < place) } }
    }

    @Test
    fun aNewNoteGoesAboveAllOthersEvenThoseThatTheServerHasYetToPlace() {
        val old = listOf(note("a", "position" to "a1"), note("b", "position" to "a0V"))
        val new = note("c").placeAbove(old)
        assertEquals("a0", new.getString("position"))
        assertEquals("the server will put it at Zz", "Zy", (old + note("d") + note("e")).top())
        val alone = note("f").placeAbove(emptyList())
        assertFalse("nothing is known of the others", alone.has("position"))
        assertEquals(
            listOf(null to listOf("f", "c", "b", "a")),
            (old + new + alone).on(R.string.notes),
        )
    }

    @Test
    fun aDragHandsEachNoteThePlaceItTook() {
        val notes = listOf("a", "b", "c", "d").map { note(it, "position" to "p$it") }
        val saved = notes.reordered(listOf("a", "b", "c", "d"), listOf("b", "c", "a", "d"))!!
        assertEquals(
            listOf("b" to "pa", "c" to "pb", "a" to "pc"),
            saved.map { it.id to it.getString("position") },
        )
        assertEquals("the notes on screen stay as they are", "pa", notes[0].getString("position"))
        notes[1].remove("position")
        assertNull(notes.reordered(listOf("a", "b"), listOf("b", "a")))
    }

    @Test
    fun wordsAreFoundWithoutAccentsAndFromTheirBeginning() {
        assertEquals(" acao 2 paes", "Ação: 2 (pães)".folded())
        assertEquals("", " –!".folded())
        assertTrue("pã".folded() in "Dois pães".folded())
        assertFalse("ães".folded() in "Dois pães".folded())
    }

    @Test
    fun theColorDialogMarksOnlyAColorThatAllNotesHave() {
        assertEquals("mint", listOf(note("a", "color" to "mint")).commonColor())
        val mixed = listOf(note("a", "color" to "mint"), note("b", "color" to "default"))
        assertNull(mixed.commonColor())
    }

    @Test
    fun aSyncWithoutNewsLeavesTheBoardAlone() {
        val notes = listOf(note("a"), note("b"), note("c"))
        fun stored(vararg ids: String) = ids.map { id -> note(id) }
        assertSame(notes, notes.renewed(stored("a", "b", "c")))
        assertSame("the store has an order of its own", notes, notes.renewed(stored("c", "b", "a")))

        val edited = stored("a", "b", "c").onEach { if (it.id == "b") it.put("title", "new") }
        val next = notes.renewed(edited)
        assertEquals(listOf("a", "new", "c"), next.map { it.getString("title") })
        assertSame(notes[0], next[0])
        assertSame(notes[2], next[2])

        assertEquals(listOf("a", "c"), notes.renewed(stored("a", "c")).map { it.id })
        assertEquals(4, notes.renewed(stored("a", "b", "c", "d")).size)
    }
}
