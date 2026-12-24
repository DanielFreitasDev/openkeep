package dev.openkeep.android

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** An open note on the screen: by itself, and without a server. */
class NoteTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val account = Account.temporary(context, "http://127.0.0.1:1")
    private val shown = Shown()
    private lateinit var view: EditorView

    private fun open(note: JSONObject) {
        shown.content {
            val look = boardContext()
            val scope = rememberCoroutineScope()
            val view = remember {
                val media = EditorMedia(account, scope, note.id)
                val cards = LinkCards(account, note.id)
                EditorView(look, Draft(note), media, cards, Notices(), Unheard).also {
                    it.draft.changed = it::render
                    view = it
                }
            }
            AndroidView({ view.root }, Modifier.fillMaxSize())
            SideEffect { view.show(EditorPage()) }
        }
    }

    /** Asks the note something once it has settled. */
    private fun <T> ask(what: EditorView.() -> T): T {
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        var answer: T? = null
        shown.scenario.onActivity { answer = view.what() }
        @Suppress("UNCHECKED_CAST")
        return answer as T
    }

    @After
    fun close() {
        shown.close()
        account.db.delete()
        context.deleteSharedPreferences(account.key)
    }

    @Test
    fun oneTouchClearsTheTitle() {
        open(newNote().put("title", "Blue hour"))
        val cross = By.desc(context.getString(R.string.ed_clear_title))
        val title = see("Blue hour")
        assertFalse("nobody writes there yet", device.hasObject(cross))
        title.click()
        see(cross).click()
        miss("Blue hour")
        miss(cross)
        assertEquals("", ask { draft.current.getString("title") })
        assertTrue("one can go on writing", ask { field?.text?.isEmpty() == true })
        assertFalse(ask { draft.canUndo })
    }
}
