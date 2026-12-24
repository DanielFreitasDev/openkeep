package dev.openkeep.android

import android.graphics.Bitmap
import android.graphics.Matrix
import android.view.LayoutInflater
import android.view.View
import android.widget.FrameLayout
import androidx.core.graphics.applyCanvas
import androidx.core.graphics.createBitmap
import androidx.core.graphics.get
import androidx.core.view.isVisible
import androidx.test.platform.app.InstrumentationRegistry
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The pictures that notes can have behind them. */
class SceneTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val names = art.drop(1)

    private fun draw(name: String, width: Int, height: Int, fromRight: Boolean = false): Bitmap {
        val scene = context.scene(name)!!
        if (fromRight) scene.layoutDirection = View.LAYOUT_DIRECTION_RTL
        scene.setBounds(0, 0, width, height)
        return createBitmap(width, height).applyCanvas(scene::draw)
    }

    @Test
    fun everyBackgroundHasAPicture() {
        assertNull(context.scene("none"))
        for (name in names) {
            assertNotNull(name, scenePicture(name))
            assertNotNull(name, context.sceneSample(name))
        }
    }

    @Test
    fun aSceneKeepsToTheEndOfTheBottom() {
        for (name in names) {
            val whole = draw(name, 400, 400)
            assertTrue("$name reaches the corner", whole[399, 399] ushr 24 == 255)
            val low = Bitmap.createBitmap(whole, 0, 300, 400, 100)
            assertTrue("$name on a low card", draw(name, 400, 100).sameAs(low))
            val narrow = Bitmap.createBitmap(whole, 220, 0, 180, 400)
            assertTrue("$name in an open note", draw(name, 180, 400).sameAs(narrow))
            val turned = Matrix().apply { setScale(-1f, 1f) }
            val mirrored = Bitmap.createBitmap(whole, 0, 0, 400, 400, turned, false)
            assertTrue("$name from the right", draw(name, 400, 400, true).sameAs(mirrored))
        }
    }

    /** How high the part of a card is that has its words, or 0 if there is none. */
    private fun room(note: JSONObject): Int {
        val look = BoardContext(context, dark = false)
        val account = Account.temporary(context, "http://127.0.0.1:1")
        var room = 0
        instrumentation.runOnMainSync {
            val view =
                LayoutInflater.from(look).inflate(R.layout.board_card, FrameLayout(look), false)
            NoteHolder(view as BoardCard).bind(note, CardLook(account, dark = false, emptyMap()))
            val width = View.MeasureSpec.makeMeasureSpec(500, View.MeasureSpec.EXACTLY)
            view.measure(width, View.MeasureSpec.UNSPECIFIED)
            val words = view.findViewById<View>(R.id.card_interior)
            if (words.isVisible) room = words.measuredHeight
        }
        return room
    }

    @Test
    fun aPictureWithoutWordsHasItsSceneBelowIt() {
        val picture =
            obj("id" to "${UUID.randomUUID()}", "kind" to "image", "mimeType" to "image/png")
                .put("width", 200)
                .put("height", 100)
        val note = newNote().put("attachments", JSONArray().put(picture))
        assertEquals(0, room(note))
        assertEquals(context.pixels(64f), room(note.put("background", "travel")))
    }
}
