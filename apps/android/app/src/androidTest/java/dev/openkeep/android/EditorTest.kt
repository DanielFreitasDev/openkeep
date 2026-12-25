package dev.openkeep.android

import android.content.ClipDescription
import android.content.ClipboardManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import androidx.core.view.ViewCompat
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.jsoup.Jsoup
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** What the fields of the open note make of what is written there. */
@RunWith(AndroidJUnit4::class)
class EditorTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    /** What a field tells of what happens to it. */
    private class Heard : EditorField.Listener {
        var html = ""
        val edits = mutableListOf<Edit>()
        var before: Caret? = null
        var undone = 0
        var isFull = false

        override fun written(text: String, html: String, edit: Edit, before: Caret?) {
            this.html = html
            this.before = before
            edits += edit
        }

        override fun undo() {
            undone++
        }

        override fun full() {
            isFull = true
        }
    }

    /** A field of the note with [html], as the keyboard sees it. */
    private fun field(
        html: String,
        of: String = Caret.BODY,
        use: EditorField.(Heard, InputConnection) -> Unit,
    ) =
        instrumentation.runOnMainSync {
            val field = EditorField(BoardContext(instrumentation.targetContext, dark = false))
            field.most = BODY_MAX
            field.show(of, html)
            val heard = Heard()
            field.listener = heard
            field.use(heard, field.onCreateInputConnection(EditorInfo())!!)
        }

    private fun InputConnection.type(words: String) = words.forEach { commitText(it.toString(), 1) }

    @Test
    fun marksThatCrossRemainWellNested() =
        field("<h1>A &amp; B</h1><p>One two</p><p></p>") { heard, _ ->
            assertEquals("A & B\nOne two\n", text.toString())
            setSelection(6, 10)
            toggle("strong")
            setSelection(8, 13)
            toggle("em")
            val page = Jsoup.parseBodyFragment(heard.html)
            assertEquals("A & B", page.select("h1").text())
            assertEquals("e", page.select("strong em, em strong").text())
            assertEquals(text.toString(), decodeBody(heard.html).toString())
            assertEquals(heard.html, encodeBody(decodeBody(heard.html)))
        }

    @Test
    fun whatIsTypedHasTheMarksOfItsPlaceOrThoseJustChosen() =
        field("<p><strong>Bold</strong> plain</p>") { heard, keyboard ->
            setSelection(4)
            assertEquals(setOf("strong"), styles)
            keyboard.type("er")
            assertEquals("<p><strong>Bolder</strong> plain</p>", heard.html)
            toggle("strong")
            keyboard.type("s")
            assertEquals("<p><strong>Bolder</strong>s plain</p>", heard.html)
            assertEquals(Caret(Caret.BODY, 6), heard.before)
        }

    @Test
    fun aListGoesOnByItselfUntilThatIsTakenBack() =
        field("") { heard, keyboard ->
            bullets = true
            keyboard.type("* Milk\n")
            assertEquals("• Milk\n• ", text.toString())
            // Taking back only the bullet is a matter of undoing the latest step.
            keyboard.deleteSurroundingText(1, 0)
            assertEquals(1, heard.undone)
            assertEquals(Edit.Step, heard.edits.last())
        }

    @Test
    fun onlyASignWithRoomAfterItMakesAList() =
        field("") { _, keyboard ->
            bullets = true
            keyboard.type("  Milk\n-Tea\n")
            assertEquals("  Milk\n-Tea\n", text.toString())
            keyboard.type("- - Rice\n")
            assertEquals("  Milk\n-Tea\n- - Rice\n- ", text.toString())
        }

    @Test
    fun anEmptyPointEndsTheListUntilThatIsTakenBack() =
        field("<p>- Milk</p><p>- </p><p>- Tea</p>") { heard, keyboard ->
            bullets = true
            setSelection(9)
            keyboard.type("\n")
            assertEquals("- Milk\n\n- Tea", text.toString())
            assertEquals(7, selectionStart)
            keyboard.deleteSurroundingText(1, 0)
            assertEquals(1, heard.undone)
        }

    @Test
    fun theLinesAfterANewOneAreNumberedAgain() =
        field("<p>1. a</p><p>  2. b</p><p>7) c</p><p>d</p><p>3. e</p>") { _, keyboard ->
            bullets = true
            setSelection(4)
            keyboard.type("\n")
            assertEquals("1. a\n2. \n  3. b\n4) c\nd\n3. e", text.toString())
        }

    @Test
    fun aTextTakesNoMoreThanItMayHold() =
        field("<p>1234</p>") { heard, keyboard ->
            most = 5
            setSelection(4)
            keyboard.commitText("567", 1)
            assertEquals("12345", text.toString())
            assertTrue(heard.isFull)
        }

    @Test
    fun whatIsCutTakesASpaceAlongAndKeepsItsLooks() {
        lateinit var clipboard: ClipboardManager
        field("<p>one <strong>two</strong> three</p>") { heard, _ ->
            clipboard = context.getSystemService(ClipboardManager::class.java)
            setSelection(4, 7)
            onTextContextMenuItem(android.R.id.cut)
            assertEquals("<p>one three</p>", heard.html)
            assertEquals("cutting is a step of its own", listOf(Edit.Step), heard.edits)
            assertEquals(Caret(Caret.BODY, 4, 7), heard.before)
        }
        // Only the app on the screen may look.
        if (clipboard.hasPrimaryClip()) {
            val clip = clipboard.primaryClip!!
            assertTrue(clip.description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML))
            assertEquals("two", clip.getItemAt(0).text)
            assertEquals("<p><strong>two</strong></p>", clip.getItemAt(0).htmlText)
        }
    }

    @Test
    fun theKeyboardLearnsThatPicturesAreWelcome() =
        field("") { _, _ ->
            val kinds = ViewCompat.getOnReceiveContentMimeTypes(this)
            assertEquals(listOf("image/*"), kinds?.toList())
            val info = EditorInfo()
            onCreateInputConnection(info)
            assertEquals(listOf("image/*"), info.contentMimeTypes?.toList())
        }

    @Test
    fun aSyncLeavesTheCaretInItsPlaceInTheText() =
        field("<p>one two</p>") { heard, _ ->
            setSelection(7)
            show(Caret.BODY, "<p>zero one two</p>")
            assertEquals("zero one two", text.toString())
            assertEquals(12, selectionStart)
            assertTrue("nobody here wrote that", heard.edits.isEmpty())
        }

    private fun draft(html: String = "") = Draft(newNote().put("bodyHtml", html))

    private fun Draft.items() = current.rows("items")

    private fun Draft.words() = items().map { it.getString("text") }

    /** Types [text] as the whole of a [field], [at] this time. */
    private fun Draft.type(field: String, text: String, at: Long = 0, edit: Edit = Edit.Typed) =
        write(field, text, if (field == Caret.TITLE) text else text.plainBody(), edit, now = at)

    /** How many steps there are to undo. */
    private fun Draft.steps(): Int {
        var steps = 0
        while (canUndo) {
            step(back = true)
            steps++
        }
        repeat(steps) { step(back = false) }
        return steps
    }

    @Test
    fun checkboxesBecomeTextAndUndoBringsTheSameItemsBack() {
        val draft = Draft(newNote(true).put("bodyHtml", "<p>Header</p>"))
        val saved = mutableListOf<JSONObject>()
        draft.save = { note, _ -> saved.add(note) }
        assertTrue(draft.add())
        val item = draft.items().single().id
        assertEquals(Caret(item), draft.caret)
        draft.type(item, "Milk & honey")
        assertNull(draft.convert())
        assertEquals("text", draft.current.getString("type"))
        assertEquals(
            "<p>Header</p><p>Milk &amp; honey</p><p></p>",
            draft.current.getString("bodyHtml"),
        )
        assertTrue(draft.items().isEmpty())
        draft.update(content = false) { put("pinned", true) }
        draft.step(back = true)
        assertTrue("a pin is no part of the text", draft.current.getBoolean("pinned"))
        assertEquals(item, draft.items().single().id)
        assertEquals(listOf("Milk & honey"), draft.words())
        draft.step(back = false)
        assertEquals("text", draft.current.getString("type"))
        assertEquals("what was saved stays as it was", "", saved.first().words())
    }

    private fun JSONObject.words() = rows("items").joinToString { it.getString("text") }

    @Test
    fun everyLineBecomesAnItemWithItsLooks() {
        val source = "<h2>Market</h2><p><strong>MilkTea</strong><br>Apples</p>"
        val draft = draft(source)
        assertNull(draft.convert())
        assertEquals("", draft.current.getString("bodyHtml"))
        assertEquals(listOf("Market", "MilkTea", "Apples"), draft.words())
        assertEquals("<h2>Market</h2>", draft.items().first().getString("html"))
        assertEquals("at the end of the last", Caret(draft.items().last().id), draft.caret)
        assertTrue(draft.split(draft.items()[1].id, 4, 4))
        assertEquals("<p><strong>Milk</strong></p>", draft.items()[1].getString("html"))
        assertEquals("<p><strong>Tea</strong></p>", draft.items()[2].getString("html"))
        assertEquals(Caret(draft.items()[2].id, 0), draft.caret)
        draft.step(back = true)
        assertEquals("MilkTea", draft.words()[1])
        draft.step(back = true)
        assertEquals(source, draft.current.getString("bodyHtml"))
        assertFalse(draft.canUndo)
    }

    @Test
    fun aLineTooLongForAnItemLeavesTheNoteAsItIs() {
        val source = "<p>First</p><p>" + "x".repeat(ITEM_MAX + 1) + "</p>"
        val draft = draft(source)
        draft.save = { _, _ -> fail("nothing has changed") }
        assertEquals(R.string.ed_line_too_long, draft.convert())
        assertEquals(source, draft.current.getString("bodyHtml"))
        assertEquals("text", draft.current.getString("type"))
        assertFalse(draft.canUndo)
    }

    @Test
    fun checkedItemsFollowTheOthersOrAreLeftOut() {
        val draft = draft("<p>A</p><p>B</p><p>C</p>")
        assertNull(draft.convert())
        val (a, b, c) = draft.items().map { it.id }
        draft.check(b, true)
        draft.move(c, a)
        assertEquals(listOf("C", "A", "B"), draft.words())
        assertNull(draft.convert(keepChecked = false))
        assertEquals("C\nA\n", decodeBody(draft.current.getString("bodyHtml")).toString())
        draft.step(back = true)
        assertNull(draft.convert())
        assertEquals("C\nA\nB\n", decodeBody(draft.current.getString("bodyHtml")).toString())
    }

    @Test
    fun aTextThatNoItemCanHoldStaysAboveTheList() {
        val source = "<p><a href=\"https://example.org\">Details</a></p>"
        val draft = draft(source)
        assertNull(draft.convert())
        assertEquals(source, draft.current.getString("bodyHtml"))
        assertEquals(listOf(""), draft.words())
        assertNull(draft.convert())
        assertEquals("$source<p></p>", draft.current.getString("bodyHtml"))
    }

    @Test
    fun typingIsOneStepUntilItRestsOrTurnsToErasing() {
        val draft = draft()
        draft.type(Caret.BODY, "a")
        draft.type(Caret.BODY, "ab", at = 2000)
        draft.type(Caret.TITLE, "t", at = 3000)
        assertEquals("what is written in the title is none", 1, draft.steps())
        draft.type(Caret.BODY, "abc", at = 5001)
        assertEquals("after going back and forth", 2, draft.steps())
        draft.type(Caret.BODY, "ab", at = 5002, edit = Edit.Erased)
        draft.type(Caret.BODY, "a", at = 5003, edit = Edit.Erased)
        assertEquals(3, draft.steps())
        draft.type(Caret.BODY, "a b c", at = 5004, edit = Edit.Step)
        draft.type(Caret.BODY, "a b cd", at = 5005)
        assertEquals("nothing joins what was pasted", 5, draft.steps())
    }

    @Test
    fun theCaretGoesBackAndForthWithTheText() {
        val draft = draft("<p>one</p>")
        var here: Caret? = Caret(Caret.BODY, 0, 3)
        draft.here = { here }
        val before = here
        here = Caret(Caret.BODY, 1)
        draft.write(Caret.BODY, "x", "<p>x</p>", Edit.Typed, before, now = 0)
        here = Caret(Caret.TITLE, 0)
        draft.step(back = true)
        assertEquals(before, draft.caret)
        draft.step(back = false)
        assertEquals(Caret(Caret.BODY, 1), draft.caret)
    }

    @Test
    fun theTitleIsNoPartOfWhatCanBeUndone() {
        val draft = draft()
        draft.type(Caret.BODY, "a")
        draft.type(Caret.TITLE, "one")
        draft.step(back = true)
        assertEquals("one", draft.current.getString("title"))
        assertEquals("", draft.current.getString("bodyHtml"))
        draft.type(Caret.TITLE, "two")
        assertTrue("nor does it take away what can be done again", draft.canRedo)
        draft.step(back = false)
        assertEquals("two", draft.current.getString("title"))
        assertEquals("<p>a</p>", draft.current.getString("bodyHtml"))
    }

    @Test
    fun movingTheFirstItemUpIsAStepToUndo() {
        val draft = draft("<p>A</p><p>B</p>")
        draft.convert()
        val (first, last) = draft.items().map { it.id }
        val before = draft.steps()
        draft.step(last, down = true)
        assertEquals(before, draft.steps())
        draft.step(first, down = false)
        assertEquals(before + 1, draft.steps())
        assertEquals(listOf(first, last), draft.items().map { it.id })
    }

    @Test
    fun aPastedTextFillsAnItemForEachLine() {
        val draft = draft("<p>A</p><p>B</p>")
        draft.convert()
        val (a, b) = draft.items().map { it.id }
        assertTrue(draft.spread(a, decodeBody("<p>A1</p><p><em>2</em></p><p>3</p>"), at = 5))
        assertEquals(listOf("A1", "2", "3", "B"), draft.words())
        assertEquals("<p><em>2</em></p>", draft.items()[1].getString("html"))
        assertEquals(Caret(draft.items()[2].id, 0), draft.caret)
        assertFalse(draft.spread(b, decodeBody("x".repeat(ITEM_MAX + 1)), at = 0))
        draft.join(b)
        assertEquals(listOf("A1", "2", "3B"), draft.words())
        assertEquals(Caret(draft.items()[2].id, 1), draft.caret)
    }

    @Test
    fun aCheckedItemTakesThePlaceOfTheOneBeingTyped() {
        val draft = draft("<p>ap</p><p>Apples</p>")
        draft.convert()
        val (typed, old) = draft.items().map { it.id }
        draft.check(old, true)
        draft.suggest(typed, old)
        assertEquals(listOf("Apples "), draft.words())
        assertEquals(typed, draft.items().single().id)
        assertFalse(draft.items().single().checked)
    }

    @Test
    fun wordsFromElsewhereGoToTheEnd() {
        val text = draft("<p>One</p>")
        assertTrue(text.append(" two\nthree "))
        assertEquals("<p>One</p><p></p><p>two</p><p>three</p>", text.current.getString("bodyHtml"))
        val blank = draft("<p></p>")
        assertTrue(blank.append("two"))
        assertEquals("<p>two</p>", blank.current.getString("bodyHtml"))
        val list = Draft(newNote(true)).apply { begin() }
        assertFalse("nobody takes back that a list has an item", list.canUndo)
        assertTrue(list.append("two\n\n three"))
        assertEquals(listOf("", "two", "three"), list.words())
        list.step(back = true)
        assertEquals(listOf(""), list.words())
        assertFalse(draft("x".repeat(BODY_MAX).plainBody()).append("more"))
    }

    @Test
    fun aSyncKeepsWhatCanBeUndoneUnlessItBringsSomethingNew() {
        val draft = Draft(newNote(true))
        draft.add()
        val id = draft.items().single().id
        draft.type(id, "Apples")
        val synced = draft.current.cloneNote()
        // The server tells the text again in its own words, and gives the item an id.
        synced.rows("items").single().put("id", "server").put("html", "").put("position", "a0")
        draft.accept(synced) { if (it == id) "server" else it }
        assertEquals("the field stays the same", id, draft.field("server"))
        assertTrue(draft.canUndo)
        val next = synced.cloneNote().put("title", "From elsewhere")
        draft.accept(next) { it }
        assertEquals("From elsewhere", draft.current.getString("title"))
        assertTrue("the title is no part of any step", draft.canUndo)
        draft.accept(next.cloneNote().put("bodyHtml", "<p>Above</p>")) { it }
        assertFalse(draft.canUndo)
    }
}
