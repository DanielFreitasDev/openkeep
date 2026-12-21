package dev.openkeep.android

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.ui.geometry.Offset
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.jsoup.Jsoup
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class EditorTest {
    @Test
    fun markupRoundTripsAndCrossingSelectionsRemainWellNested() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        instrumentation.runOnMainSync {
            val field = EditorField(instrumentation.targetContext, true)
            var last = ""
            field.commit = { html, _ -> last = html }
            field.setText(decodeBody("<h1>A &amp; B</h1><p>One two</p><p></p>"))
            assertEquals("A & B\nOne two\n", field.text.toString())
            field.setSelection(6, 10)
            field.toggle("strong")
            field.setSelection(8, 13)
            field.toggle("em")
            val doc = Jsoup.parseBodyFragment(last)
            assertEquals("A & B", doc.select("h1").text())
            assertEquals("e", doc.select("strong em, em strong").text())
            assertEquals(field.text.toString(), decodeBody(last).toString())
            assertEquals(last, encodeBody(decodeBody(last)))
        }
    }

    @Test
    fun checklistToTextPreservesOfflineChangesAndUndoRetainsMetadata() {
        val initial = newNote(true).put("bodyHtml", "<p>Header</p>")
        val session = Draft(initial)
        val changes = mutableListOf<JSONObject>()
        session.save = { changes.add(it) }
        session.addItem()
        val itemId = changes.single().rows("items").single().id
        session.item(itemId) { a, i -> a[i].put("text", "Milk & honey") }
        session.convert()
        assertEquals(
            "Header Milk & honey",
            Jsoup.parse(session.current.getString("bodyHtml")).text(),
        )
        assertTrue(session.current.rows("items").isEmpty())
        session.update(false) { put("pinned", true) }
        session.step(true)
        assertTrue(session.current.getBoolean("pinned"))
        assertEquals(itemId, session.current.rows("items").single().id)
        assertEquals("Milk & honey", session.current.rows("items").single().getString("text"))
        session.step(false)
        assertEquals("text", session.current.getString("type"))
        assertEquals("", changes.first().rows("items").single().getString("text"))
    }

    @Test
    fun showCheckboxesSplitsParagraphsAndPreservesRichTextDuringEntry() {
        val source = "<h2>Market</h2><p><strong>MilkTea</strong><br>Apples</p>"
        val draft = Draft(newNote().put("bodyHtml", source))
        assertTrue(draft.convert())
        assertEquals("", draft.current.getString("bodyHtml"))
        val rows = draft.current.rows("items")
        assertEquals(listOf("Market", "MilkTea", "Apples"), rows.map { it.getString("text") })
        assertEquals("<h2>Market</h2>", rows.first().getString("html"))
        draft.addItem(rows[1].id, 4..4)
        val split = draft.current.rows("items")
        assertEquals("<p><strong>Milk</strong></p>", split[1].getString("html"))
        assertEquals("<p><strong>Tea</strong></p>", split[2].getString("html"))
        assertEquals(draft.newItem, split[2].id)
        draft.step(true)
        assertEquals("MilkTea", draft.current.rows("items")[1].getString("text"))
        draft.step(true)
        assertEquals(source, draft.current.getString("bodyHtml"))
    }

    @Test
    fun convertingOverlongRowsCannotTruncateOrCommitAPartialDraft() {
        val source = "<p>First</p><p>" + "x".repeat(1001) + "</p>"
        val draft = Draft(newNote().put("bodyHtml", source))
        draft.save = { fail("Rejected conversion must be atomic") }
        assertFalse(draft.convert())
        assertEquals(source, draft.current.getString("bodyHtml"))
        assertTrue(draft.undo.isEmpty())
        assertEquals("text", draft.current.getString("type"))
    }

    @Test
    fun moveAndHideCheckboxesRespectDisplayedGroupsAndExplicitDeletion() {
        val draft = Draft(newNote().put("bodyHtml", "<p>A</p><p>B</p><p>C</p>"))
        assertTrue(draft.convert())
        val rows = draft.current.rows("items")
        draft.item(rows[1].id) { entries, i -> entries[i].put("checked", true) }
        draft.moveItem(rows[2].id, -1, 1)
        val first = draft.current.rows("items").first()
        assertEquals("C", first.getString("text"))
        assertEquals(0, first.getInt("indent"))
        assertTrue(draft.convert(keepChecked = false))
        assertEquals("C\nA", decodeBody(draft.current.getString("bodyHtml")).toString())
        draft.step(true)
        assertTrue(draft.convert())
        assertEquals("C\nA\nB", decodeBody(draft.current.getString("bodyHtml")).toString())
    }

    @Test
    fun unsupportedChecklistMarksRemainIntactInMixedNotes() {
        val source = "<p><a href=\"https://example.org\">Details</a></p>"
        val draft = Draft(newNote().put("bodyHtml", source))
        assertTrue(draft.convert())
        assertEquals(source, draft.current.getString("bodyHtml"))
        assertEquals("", draft.current.rows("items").single().getString("text"))
        assertTrue(draft.convert())
        assertEquals(source, draft.current.getString("bodyHtml"))
    }

    @Test
    fun acknowledgementPreservesInputIdentityAndHistoryButRemoteChangesClearIt() {
        val draft = Draft(newNote(true))
        draft.addItem()
        val id = draft.current.rows("items").single().id
        draft.item(id) { entries, i ->
            entries[i].put("html", "<p>Apples</p>").put("text", "Apples")
        }
        val remote = draft.current.cloneNote()
        remote.rows("items").single().put("id", "server").put("html", "").put("position", "a0")
        draft.accept(remote) { if (it == id) "server" else it }
        assertEquals(id, draft.viewKey("server"))
        assertEquals(2, draft.undo.size)
        draft.accept(remote.cloneNote().put("title", "Remote")) { it }
        assertTrue(draft.undo.isEmpty())
    }

    @Test
    fun vectorRoundTripAndHitTestingMatchPaintedLine() {
        val stroke = Stroke("pen", "#202124", 6f, listOf(Offset(2f, 32f), Offset(98f, 32f)))
        val decoded = decodeStroke(JSONObject(stroke.encode().toString()))
        assertEquals(stroke, decoded)
        assertTrue(decoded.contains(Offset(50f, 32f)))
        assertFalse(decoded.contains(Offset(50f, 90f)))
        val bitmap = Bitmap.createBitmap(100, 100, Bitmap.Config.ARGB_8888)
        Page("none", listOf(decoded)).draw(Canvas(bitmap), 100, 100)
        assertEquals(0xff202124.toInt(), bitmap.getPixel(50, 32))
        assertEquals(0xffffffff.toInt(), bitmap.getPixel(50, 90))
    }
}
