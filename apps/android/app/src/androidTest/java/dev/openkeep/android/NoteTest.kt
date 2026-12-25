package dev.openkeep.android

import android.os.SystemClock
import android.text.Editable
import android.view.Gravity
import android.view.View
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.children
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import com.google.android.material.shape.MaterialShapeDrawable
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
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

    private fun list(vararg items: String) =
        newNote(true)
            .put(
                "items",
                JSONArray(
                    items.map { obj("id" to it, "text" to it, "checked" to it.endsWith("!")) }
                ),
            )

    /** Asks the note something once it has settled. */
    private fun <T> ask(what: EditorView.() -> T): T {
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        var answer: T? = null
        shown.scenario.onActivity { answer = view.what() }
        @Suppress("UNCHECKED_CAST")
        return answer as T
    }

    /** Asks the note something once the keyboard is there and the list no longer moves for it. */
    private fun <T> askAtRest(what: EditorView.() -> T): T {
        shown.scenario.keyboard(on = true)
        var last: Any? = null
        soon("the list is at rest") {
            SystemClock.sleep(200)
            val now = ask { list.rows.run { scrollY to height } }
            Unit.takeIf { now == last }.also { last = now }
        }
        return ask(what)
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

    @Test
    fun aNewItemComesNoFartherIntoSightThanItsCaretNeeds() {
        open(list(*Array(30) { "Item $it" }))
        see("Item 0")
        ask {
            // The last one that shows as a whole gets a neighbor.
            val whole = list.rows.children.filter { it is ItemView && it.bottom <= bottom() }
            val last = list.rows.rowOf(whole.maxBy { it.top }) as ItemRow
            draft.split(last.id, ITEM_MAX, ITEM_MAX)
        }
        val (row, caret) =
            askAtRest {
                val field = checkNotNull(field)
                val text = field.layout
                val line = item.top + field.top + field.totalPaddingTop + text.getLineBottom(0)
                item.bottom - bottom() to line - bottom()
            }
        assertTrue("the caret is in sight, but for $caret pixels", caret <= 0)
        assertTrue("the rest of the row is not, but for $row pixels", row > 0)
    }

    @Test
    fun theListScrollsNoFartherThanTheCaretNeeds() {
        open(list(*Array(60) { "Item $it" }))
        see("Item 0")
        fun goTo(item: String) {
            ask {
                draft.caret = Caret(draft.field(item))
                render()
            }
        }
        // As when undoing something that was done to an item far away.
        goTo("Item 40")
        val below = askAtRest { item.bottom - bottom() }
        assertTrue("it ends $below pixels below the edge", below in 0..<ask { item.height })
        goTo("Item 5")
        val above = askAtRest { list.rows.scrollY - item.top }
        assertTrue("it starts $above pixels above the edge", above in 0..<ask { item.height })
    }

    @Test
    fun theKeyboardOnlyComesUpAgainInAFieldThatDidNotHaveTheCaret() {
        open(list("one", "two"))
        fun change(item: String, how: Editable.() -> Unit) {
            see(item).click()
            soon("$item has the caret") { Unit.takeIf { ask { "${field?.text}" == item } } }
            shown.scenario.keyboard(on = true)
            ask { checkNotNull(field?.text).how() }
        }
        // To type and to erase are two steps, however soon one follows the other.
        change("two") { append("!") }
        change("one") { delete(0, 1) }
        device.pressBack()
        shown.scenario.keyboard(on = false)
        ask { draft.step(back = true) }
        see("one")
        SystemClock.sleep(600)
        shown.scenario.keyboard(on = false)
        ask { draft.step(back = true) }
        see("two")
        shown.scenario.keyboard(on = true)
    }

    /** The item that is being written in. */
    private val EditorView.item
        get() = checkNotNull(field).parent as ItemView

    /** Where the part of the list that shows ends. */
    private fun EditorView.bottom() = list.rows.scrollY + list.rows.height

    @Test
    fun aTextLeavesNoEmptyLineOverTheItemsItBecame() {
        open(newNote().put("bodyHtml", "one\ntwo".plainBody()))
        see(By.textStartsWith("one")).click()
        ask { write() }
        val place = ask {
            convert()
            list.rows.indexOf(Caret.BODY)
        }
        // For a single frame would be enough to have the list scroll for it.
        assertEquals("the text is still there", -1, place)
        assertEquals("two", ask { "${field?.text}" })
    }

    @Test
    fun undoingWhatWasDoneWithoutACaretLeavesNone() {
        open(list("one", "two"))
        see("one")
        ask {
            draft.here = ::caret
            convert()
        }
        assertEquals("the text has the caret", "one\ntwo\n", ask { "${field?.text}" })
        ask { draft.step(back = true) }
        see("two").click()
        // The text would show as an empty line for as long as the caret is there.
        assertEquals(-1, ask { list.rows.indexOf(Caret.BODY) })
        ask {
            draft.check("one", true)
            field?.clearFocus()
            draft.check("two", true)
        }
        see("Title").click()
        ask { draft.step(back = true) }
        assertEquals("the title keeps it", Caret.TITLE, ask { caret()?.field })
        see("one").click()
        ask {
            draft.step(back = false)
            draft.step(back = true)
        }
        assertEquals("nobody wrote anywhere", null, ask { caret() })
    }

    @Test
    fun aLabelIsOfferedEvenIfThereIsNoneYet() {
        open(newNote().put("title", "Trip").put("bodyHtml", "<p>To </p>"))
        see("To ").click()
        ask { field?.append("#") }
        assertFalse("there is nothing to offer yet", ask { suggestions.open })
        ask { field?.append("v") }
        see(context.getString(R.string.ed_suggest_label, "v"))
    }

    @Test
    fun theBarsLookLikeTheNoteOnceItHasBeenLeft() {
        open(list(*Array(60) { "Item $it" }))
        see("Item 0")
        val note = ask { color }
        fun below() = ask {
            val bar = root.findViewById<View>(R.id.editor_tools).background as MaterialShapeDrawable
            bar.fillColor?.defaultColor
        }
        assertNotEquals("the text goes on under it", note, below())
        ask { bars.settle() }
        assertEquals(note, below())
        // As in Keep that lasts until an end of the text goes out of sight or comes back.
        ask { list.rows.scrollBy(0, 1) }
        assertNotEquals(note, below())
    }

    @Test
    fun aPopupStillKnowsHowFarItsColorsWereScrolled() {
        lateinit var popup: NotePopup
        lateinit var anchor: View
        shown.view { look ->
            popup = NotePopup(look)
            View(look).also { anchor = it }
        }
        fun colors(): View? {
            var strip: View? = null
            shown.scenario.onActivity { strip = popup.contentView.findViewById(R.id.sheet_colors) }
            return strip?.takeIf { it.isShown && it.width > 0 }
        }
        fun open() {
            shown.scenario.onActivity {
                popup.show(listOf(SheetRow.Colors("default") {}), color = null)
                popup.open(Corner(anchor, Gravity.BOTTOM or Gravity.LEFT, 0, 0), wide = true)
            }
        }
        open()
        val strip = soon("the colors are there", ::colors)
        shown.scenario.onActivity {
            strip.scrollTo(30, 0)
            popup.dismiss()
        }
        open()
        assertEquals(30, soon("the colors are back", ::colors).scrollX)
        shown.scenario.onActivity { popup.dismiss() }
    }

    @Test
    fun suggestionsHangFromTheLineRatherThanOverIt() {
        open(list("Milk", "Apples!"))
        see("Milk").click()
        val line = ask {
            field?.setText("ap")
            // They are placed right then, and nobody tells them if this grows only later.
            root.findViewById<View>(R.id.editor_anchor).height
        }
        see(By.desc(context.getString(R.string.ed_suggest_item, "Apples!")))
        assertTrue("the line they hang from is $line pixels tall", line > 0)
    }
}
