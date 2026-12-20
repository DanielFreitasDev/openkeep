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
