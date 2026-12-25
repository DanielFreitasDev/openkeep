package dev.openkeep.android

import android.graphics.Rect
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.View.MeasureSpec
import android.view.ViewGroup
import android.widget.EditText
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.core.graphics.Insets
import androidx.core.view.GravityCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.descendants
import androidx.drawerlayout.widget.DrawerLayout
import androidx.recyclerview.widget.RecyclerView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import com.google.android.material.appbar.AppBarLayout
import com.google.android.material.chip.Chip
import java.time.Instant
import java.util.regex.Pattern
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test

/** The board by itself: with notes of its own, and without a server. */
class BoardTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val account = Account.temporary(context, "http://127.0.0.1:1")
    private val shown = Shown()
    private var chosen by mutableStateOf(emptySet<String>())
    private var covered by mutableStateOf(false)
    private var accounts by mutableIntStateOf(1)
    private val turns = mutableListOf<Boolean>()
    private val menus = mutableListOf<String>()
    private lateinit var stage: NoteStage
    private val created = mutableListOf<JSONObject>()
    private val opened = mutableListOf<String>()
    private var notes by
        mutableStateOf(
            listOf(
                newNote().put("title", "Blue hour").put("position", "a1"),
                newNote(true).put("title", "Lemon cake").put("position", "a2"),
                newNote().put("title", "Old plans").put("position", "a3").put("archived", true),
            )
        )

    @Before
    fun board() {
        val book = LabelBook(account) {}
        shown.content {
            val look = boardContext()
            stage = remember { CoverStage(look) }
            Board(
                account,
                notes,
                book,
                chosen,
                { chosen = it },
                { opened += it },
                { note, _ -> created += note },
                { _, _ -> },
                { _, _ -> },
                { menus += it },
                busy = false,
                loading = false,
                status = 0,
                sync = {},
                mutate = ::change,
                look = look,
                stage = stage,
                covered = covered,
                accounts = accounts,
                turnAccount = { forward, refused ->
                    turns += forward
                    refused()
                },
            )
        }
        card("Blue hour")
        // As in the reference, a card can only be swiped once it has faded in.
        soon("the cards are in place") {
            var moving = true
            shown.scenario.onActivity { activity ->
                moving = activity.findViewById<RecyclerView>(R.id.board_list).isAnimating
            }
            true.takeIf { !moving }
        }
    }

    private fun change(action: String, some: List<JSONObject>) {
        assertEquals("archive", action)
        val ids = some.map { it.id }
        notes = notes.map { if (it.id in ids) it.cloneNote().put("archived", true) else it }
    }

    @After
    fun close() {
        shown.close()
        account.db.delete()
    }

    private fun words(id: Int) = context.getString(id)

    private fun button(id: Int) = see(By.desc(words(id)))

    /** A screen reader hears a card as one thing. */
    private fun card(title: String) = see(By.descContains("$title. "))

    private fun noCard(title: String) = miss(By.descContains("$title. "))

    @Test
    fun aLongPressOnTheButtonOffersEveryKindOfNote() {
        button(R.string.create).longClick()
        for (kind in listOf(R.string.text, R.string.audio, R.string.draw, R.string.image)) see(
            words(kind)
        )
        see(words(R.string.checklist)).click()
        miss(words(R.string.checklist))
        assertEquals("list", created.single().getString("type"))
    }

    @Test
    fun searchNarrowsByTypeAndByWordsAndReachesTheArchive() {
        see(words(R.string.search)).click()
        see(By.desc(words(R.string.search_lists))).click()
        card("Lemon cake")
        noCard("Blue hour")
        button(R.string.a11y_navigate_up).click()
        card("Blue hour")
        noCard("Old plans")
        see(words(R.string.search)).click()
        write(By.clazz("android.widget.EditText"), "plan")
        card("Old plans")
        noCard("Lemon cake")
    }

    @Test
    fun withoutAWordASearchIsBackAtItsTiles() {
        val field = By.clazz("android.widget.EditText")
        see(words(R.string.search)).click()
        see(By.desc(words(R.string.search_lists))).click()
        write(field, "lemon")
        card("Lemon cake")
        button(R.string.search_clear).click()
        see(By.desc(words(R.string.search_lists)))
        noCard("Lemon cake")
        write(field, " ")
        see(words(R.string.no_matching_notes))
        write(field, "hour")
        card("Blue hour")
    }

    /** How far the bar at the top has gone out of sight. */
    private val away
        get() = shown.scenario.ask { -it.findViewById<View>(R.id.board_bar).top }

    private val atTop
        get() =
            shown.scenario.ask { !it.findViewById<View>(R.id.board_list).canScrollVertically(-1) }

    private fun raised() =
        shown.scenario.ask { it.findViewById<AppBarLayout>(R.id.board_bar).isLifted }

    private fun manyNotes(archived: Boolean = false) {
        notes =
            List(60) {
                newNote()
                    .put("title", "Note $it")
                    .put("position", "a${'b' + it % 20}$it")
                    .put("archived", archived)
            }
    }

    /**
     * Drags what is on the screen, too slowly for it to go on by itself, until it is so. A busy
     * device may cut a touch short.
     */
    private fun drag(down: Boolean, what: String, reached: () -> Boolean) {
        val x = device.displayWidth / 4
        val (near, far) = device.displayHeight.let { it / 3 to it * 3 / 5 }
        soon(what) {
            if (down) device.swipe(x, near, x, far - 100, 100)
            else device.swipe(x, far, x, near, 100)
            true.takeIf { reached() }
        }
    }

    @Test
    fun aSearchBeginsAndEndsAtTheTopOfItsNotes() {
        manyNotes()
        card("Note 0")
        drag(down = false, "the bar goes away") { away > 0 && !atTop }
        drag(down = true, "it is back over notes") { away == 0 && !atTop && raised() }
        see(words(R.string.search)).click()
        shown.scenario.keyboard(on = true)
        device.pressBack()
        shown.scenario.keyboard(on = false)
        drag(down = false, "it goes away with the tiles") { away > 0 }
        shown.scenario.onActivity { it.findViewById<EditText>(R.id.board_query).setText("note") }
        card("Note 0")
        soon("the bar is back over what was found") { true.takeIf { away == 0 } }
        assertTrue(atTop)
        drag(down = false, "it goes away with the notes") { away > 0 && !atTop }
        device.pressBack()
        soon("the board is at its top, under its bar") { true.takeIf { away == 0 && atTop } }
        assertFalse(raised())
    }

    @Test
    fun whoeverChoosesANoteHasTheButtonsForItInSight() {
        manyNotes(archived = true)
        button(R.string.a11y_drawer_open).click()
        see(words(R.string.archive)).click()
        card("Note 0")
        drag(down = false, "the bar goes away") { away > 0 }
        device.findObjects(By.descContains("Note ")).let { it[it.size / 2] }.longClick()
        soon("a note is chosen, with the bar back") {
            true.takeIf { chosen.isNotEmpty() && away == 0 }
        }
        shown.scenario.onActivity { activity ->
            val bar = activity.findViewById<View>(R.id.board_selection)
            val seen = Rect()
            assertTrue(bar.getGlobalVisibleRect(seen))
            assertEquals("all of it", bar.height, seen.height())
        }
    }

    @Test
    fun whoeverOpensWhatASearchHasFoundIsDoneTyping() {
        val field = By.clazz("android.widget.EditText")
        see(words(R.string.search)).click()
        shown.scenario.keyboard(on = true)
        write(field, "lemon")
        noCard("Blue hour")
        card("Lemon cake").click()
        assertEquals(notes[1].id, soon("a note was opened") { opened.singleOrNull() })
        shown.scenario.keyboard(on = false)
        assertFalse(see(field).isFocused)
    }

    /** On a real keyboard, that is. */
    @Test
    fun enterOpensTheFirstNoteThatASearchHasFound() {
        see(words(R.string.search)).click()
        soon("the field has the focus") {
            true.takeIf { see(By.clazz("android.widget.EditText")).isFocused }
        }
        device.pressKeyCode(KeyEvent.KEYCODE_L)
        noCard("Blue hour")
        card("Lemon cake")
        device.pressEnter()
        assertEquals(notes[1].id, soon("a note was opened") { opened.singleOrNull() })
    }

    @Test
    fun aSwipeArchivesATapOpensAndALongPressSelects() {
        // Of the two, this one is away from the edge where a swipe means Back.
        card("Blue hour").swipe(Direction.LEFT, .9f, 2_000)
        noCard("Blue hour")
        assertEquals(listOf(true, false, true), notes.map { it.getBoolean("archived") })
        card("Lemon cake").click()
        assertEquals(notes[1].id, soon("a note was opened") { opened.singleOrNull() })
        card("Lemon cake").longClick()
        button(R.string.ed_pin)
        assertEquals(setOf(notes[1].id), chosen)
        assertTrue(card("Lemon cake").isSelected)
        card("Lemon cake").click()
        miss(By.desc(words(R.string.ed_pin)))
        assertEquals("a tap only took it out of the selection", 1, opened.size)
        assertTrue(chosen.isEmpty())
    }

    @Test
    fun aSwipeOverTheDiscGoesOnOnlyWhereThereIsAnotherAccount() {
        fun swipe(way: Direction) {
            val disc = By.descContains(words(R.string.a11y_account)).enabled(true)
            see(disc).swipe(way, 1f, 1_000)
            see(disc)
        }
        swipe(Direction.DOWN)
        swipe(Direction.UP)
        assertEquals(emptyList<Boolean>(), turns)
        accounts = 2
        swipe(Direction.DOWN)
        swipe(Direction.UP)
        assertEquals(listOf(true, false), turns)
        assertEquals("a swipe is no tap", emptyList<String>(), menus)
    }

    @Test
    fun aSwipeThatStopsShortIsNoTap() {
        card("Lemon cake")
        shown.scenario.onActivity { activity ->
            val card =
                (activity.window.decorView as ViewGroup).descendants.first { it is BoardCard }
            val start = SystemClock.uptimeMillis()
            fun touch(action: Int, after: Long, x: Float) =
                card.dispatchTouchEvent(MotionEvent.obtain(start, start + after, action, x, 40f, 0))
            touch(MotionEvent.ACTION_DOWN, 0, 300f)
            touch(MotionEvent.ACTION_MOVE, 10, 200f)
            touch(MotionEvent.ACTION_UP, 60, 200f)
        }
        SystemClock.sleep(300)
        assertTrue(opened.isEmpty())
        assertFalse(notes[1].getBoolean("archived"))
    }

    @Test
    fun anOpenNoteClosesIntoACardWithItsLatestText() {
        fun write(title: String) {
            notes =
                notes.map { if (it.id == notes[0].id) it.cloneNote().put("title", title) else it }
        }
        covered = true
        write("Blue hours")
        card("Blue hours")
        write("Blue hours, all of them")
        covered = false
        SystemClock.sleep(200)
        val texts = By.descContains("all of them. ")
        assertTrue("without a wait", device.hasObject(texts))
    }

    @Test
    fun aChosenCardLooksPressedOnceItHasAnotherReminderButNotAnotherTime() {
        fun remind(day: Int?) {
            val reminder = day?.let { obj("remindAt" to "2099-01-0${it}T09:00:00Z") }
            notes =
                notes.map {
                    if (it.id != notes[0].id) it
                    else it.cloneNote().put("reminder", reminder ?: JSONObject.NULL)
                }
        }
        fun pressed(): Boolean {
            shown.scenario.onActivity {}
            var pressed = false
            shown.scenario.onActivity { activity ->
                val cards = (activity.window.decorView as ViewGroup).descendants
                pressed = cards.filterIsInstance<BoardCard>().any { it.isPressed }
            }
            return pressed
        }
        card("Blue hour").longClick()
        soon("it is chosen") { true.takeIf { notes[0].id in chosen && !pressed() } }
        remind(day = 1)
        soon("it looks pressed") { true.takeIf { pressed() } }
        card("Blue hour").click()
        soon("it is not chosen") { true.takeIf { chosen.isEmpty() && !pressed() } }
        card("Blue hour").longClick()
        soon("it is chosen") { true.takeIf { notes[0].id in chosen && !pressed() } }
        remind(day = 2)
        see(By.textContains("Jan 2"))
        assertFalse(pressed())
    }

    @Test
    fun aReminderPalesTheMomentItIsDue() {
        val due = Instant.now().plusSeconds(4)
        val reminder =
            obj("remindAt" to "$due", "timezone" to "UTC", "completedAt" to JSONObject.NULL)
        notes = notes.map { it.cloneNote().put("reminder", reminder) }
        fun ink() = chip().currentTextColor.ushr(24)
        assertEquals(255, soon("a chip") { ink() })
        soon("it has paled") { ink().takeIf { it < 255 } }
        assertTrue(Instant.now() >= due)
    }

    @Test
    fun aCardShowsTheBlankLinesAroundItsText() {
        fun write(body: String) {
            notes = notes.map { it.cloneNote().put("bodyHtml", body) }
        }
        write("<p></p><p>tea</p><p></p>")
        see(By.text("\ntea\n"))
        write("<p></p><p> </p>")
        miss(By.text(Pattern.compile("\\s+")))
    }

    private fun chip(): Chip {
        var chip: Chip? = null
        soon("a chip") {
            shown.scenario.onActivity { chip = it.window.decorView.chips().firstOrNull() }
            chip
        }
        return chip!!
    }

    private fun View.chips(): Sequence<Chip> =
        (this as? ViewGroup)?.descendants.orEmpty().filterIsInstance<Chip>().filter { it.isShown }

    /** The system tells its insets when a frame has been measured but not yet laid out. */
    @Test
    fun whatTheInsetsMoveIsLaidOut() {
        shown.scenario.onActivity { activity ->
            val window = activity.window.decorView
            val board = activity.findViewById<ViewGroup>(R.id.board)
            board.requestLayout()
            generateSequence(board.parent) { it.parent }
                .filterIsInstance<View>()
                .forEach(View::forceLayout)
            window.measureAgain()
            window.coverTop(300)
            // Compose has a view of its own that nobody ever lays out.
            val waiting =
                board.descendants.filter {
                    it.isShown && it.isLayoutRequested && it.parent.parent !is ComposeView
                }
            assertEquals(emptyList<View>(), waiting.toList())
        }
    }

    /** In a window that has just opened the insets can come after the notes. */
    @Test
    fun aBoardAtItsTopStaysThereWhateverCoversIt() {
        notes =
            List(60) { newNote().put("title", "Note $it").put("position", "a${'b' + it % 20}$it") }
        card("Note 0")
        shown.scenario.onActivity { activity ->
            val window = activity.window.decorView
            val list = activity.findViewById<RecyclerView>(R.id.board_list)
            assertTrue("there is more than fits", list.canScrollVertically(1))
            window.coverTop(300)
            assertFalse(list.canScrollVertically(-1))
        }
    }

    private fun View.measureAgain() =
        measure(
            MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
        )

    /** Has the system's bars cover [height] pixels at the top of this window. */
    private fun View.coverTop(height: Int) {
        val bars = Insets.of(0, height, 0, 0)
        val type = WindowInsetsCompat.Type.systemBars()
        val insets = WindowInsetsCompat.Builder().setInsets(type, bars).build()
        ViewCompat.dispatchApplyWindowInsets(this, insets)
        measureAgain()
        layout(0, 0, width, this.height)
    }

    @Test
    fun theDrawerEndsASelectionAndStaysShutUnderANote() {
        // A finger that rests on the edge pulls the drawer out a little.
        fun peeks(): Boolean {
            var peeks = false
            val start = SystemClock.uptimeMillis()
            fun touch(action: Int) {
                val event =
                    MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, 2f, 600f, 0)
                shown.scenario.onActivity { activity ->
                    val board = activity.findViewById<DrawerLayout>(R.id.board)
                    peeks = board.isDrawerVisible(GravityCompat.START)
                    board.dispatchTouchEvent(event)
                }
                event.recycle()
            }
            touch(MotionEvent.ACTION_DOWN)
            SystemClock.sleep(600)
            touch(MotionEvent.ACTION_CANCEL)
            return peeks
        }
        card("Blue hour").longClick()
        button(R.string.ed_pin)
        assertTrue(peeks())
        miss(By.desc(words(R.string.ed_pin)))
        assertEquals(emptySet<String>(), chosen)
        shown.scenario.onActivity { cover() }
        noCard("Blue hour")
        assertFalse(peeks())
    }

    /** Puts a note on stage, though without the view that the stage then waits for. */
    private fun cover() {
        MainScope().launch(start = CoroutineStart.UNDISPATCHED) { stage.present(notes[0].id) }
    }

    @Test
    fun theBoardIsOutOfReachUnderANote() {
        fun within(change: () -> Unit): Boolean {
            var within = false
            shown.scenario.onActivity {
                change()
                within = checkNotNull(stage.board).reachable
            }
            return within
        }
        assertTrue(within {})
        assertFalse("keys and screen readers stay in the note", within(::cover))
        assertTrue(within { stage.clear() })
    }

    @Test
    fun theDrawerLeadsToTheOtherScreens() {
        button(R.string.a11y_drawer_open).click()
        see(words(R.string.archive)).click()
        card("Old plans")
        noCard("Blue hour")
        assertFalse("nothing is created there", device.hasObject(By.desc(words(R.string.create))))
        device.pressBack()
        card("Blue hour")
    }
}
