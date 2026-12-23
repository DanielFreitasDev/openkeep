package dev.openkeep.android

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AttachmentsTest {
    private fun stored(id: String, kind: String = "image", photo: String? = null) =
        obj(
            "id" to id,
            "kind" to kind,
            "photoAttachmentId" to photo,
            "createdAt" to "2026-12-22T10:00:0$id.000Z",
            "updatedAt" to "then",
            "width" to 40,
            "height" to 30,
        )

    private fun change(id: String, kind: String, vararg more: Pair<String, Any?>) =
        obj("id" to id, "kind" to kind, "mime" to "image/png", "at" to "now", *more)

    private fun List<JSONObject>.ids() = map { it.id }

    @Test
    fun theLatestComesFirstAndWhatStillWaitsBeforeThat() {
        val all =
            attachments(
                listOf(stored("2"), stored("1", "audio")),
                listOf(change("a", "attachments"), change("b", "audio")),
            )
        assertEquals(listOf("b", "a", "2", "1"), all.ids())
        assertEquals(listOf("audio", "image", "image", "audio"), all.map { it.getString("kind") })
        assertEquals(listOf(true, true, false, false), all.map { it.optBoolean("pending") })
    }

    @Test
    fun aDrawingStandsInThePlaceOfThePhotoItIsOn() {
        val photos = listOf(stored("1"), stored("2"), stored("3"))
        assertEquals(
            listOf("3", "4", "1"),
            attachments(photos + stored("4", "drawing", photo = "2"), emptyList()).ids(),
        )
        val waiting = change("a", "drawings", "photoAttachmentId" to "2")
        assertEquals(listOf("3", "a", "1"), attachments(photos, listOf(waiting)).ids())
    }

    @Test
    fun aDrawingOnAPhotoHasTheWordsInThatPhoto() {
        val photo = stored("1").put("text", "Milk").put("textStatus", "done")
        val drawing = attachments(listOf(photo, stored("2", "drawing", photo = "1")), emptyList())
        assertEquals("Milk", drawing.single().words)
        assertEquals(Reading.Done, drawing.single().reading)
    }

    @Test
    fun aNewVersionShowsInThePlaceOfTheOldOne() {
        val drawings = listOf(stored("1", "drawing"), stored("2", "drawing"))
        val again = change("a", "drawings", "replace" to "1", "width" to 80, "height" to 90)
        val now = attachments(drawings, listOf(again)).last()
        assertEquals("1", now.id)
        assertEquals("a", now.getString("file"))
        assertEquals(80 to 90, now.getInt("width") to now.getInt("height"))
        assertTrue(now.optBoolean("pending"))
        assertFalse("the note still has the old one", drawings.first().has("file"))
    }

    @Test
    fun whatIsRemovedHereIsGoneBeforeTheServerHearsOfIt() {
        val gone = change("a", REMOVED, "replace" to "2")
        assertEquals(listOf("1"), attachments(listOf(stored("1"), stored("2")), listOf(gone)).ids())
        // A new version of something that another device removed has nothing to go to.
        val late = change("b", "drawings", "replace" to "9")
        assertEquals(listOf("1"), attachments(listOf(stored("1")), listOf(late)).ids())
        // Without the drawing on it, a photo is back.
        val drawn = listOf(stored("1"), stored("2", "drawing", photo = "1"))
        assertEquals(listOf("1"), attachments(drawn, listOf(gone)).ids())
    }

    @Test
    fun aNoteShowsWhatWasKeptOnceItNoLongerHasTheVersionBefore() {
        fun entry(version: String, pending: Boolean, id: String = "1") =
            obj("id" to id, "updatedAt" to version, "pending" to pending)
        val kept = entry("kept", pending = true)
        assertFalse(entry("before", pending = false).shows(kept, "before"))
        assertFalse("an earlier one", entry("autosaved", pending = true).shows(kept, "before"))
        assertTrue(entry("kept", pending = true).shows(kept, "before"))
        assertTrue("sent already", entry("server", pending = false).shows(kept, "before"))
        assertTrue("a new one", entry("server", pending = false).shows(kept, null))
        assertFalse(entry("kept", pending = true, id = "2").shows(kept, "before"))
    }
}
