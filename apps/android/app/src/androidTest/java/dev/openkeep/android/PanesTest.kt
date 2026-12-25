package dev.openkeep.android

import android.content.res.Configuration
import android.graphics.Point
import android.view.View
import android.widget.FrameLayout
import androidx.core.content.edit
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The board and the pane of the open note beside it, in the window of any device. */
class PanesTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val prefs = Account.prefs(context)
    private val before = prefs.getInt("divider", -1)
    private val shown = Shown()
    private lateinit var divider: Divider
    private lateinit var stage: PaneStage
    private lateinit var panes: TwoPanes

    @Before fun start() = prefs.edit(commit = true) { remove("divider") }

    @After
    fun end() {
        shown.close()
        prefs.edit { if (before < 0) remove("divider") else putInt("divider", before) }
    }

    /** Shows both as wide as on a tablet that lies on its side, however few pixels there are. */
    private fun show(mirrored: Boolean = false) =
        shown.scenario.onActivity { activity ->
            val config = Configuration(activity.resources.configuration)
            config.densityDpi = activity.window.decorView.width * 160 / 1280
            val look = BoardContext(activity.createConfigurationContext(config), dark = false)
            divider = Divider(activity.application)
            stage = PaneStage(look, divider)
            panes = TwoPanes(look, FrameLayout(look), stage)
            if (mirrored) panes.layoutDirection = View.LAYOUT_DIRECTION_RTL
            activity.setContentView(panes)
        }

    private fun <T> now(look: () -> T): T {
        var found: Result<T>? = null
        shown.scenario.onActivity { found = runCatching(look) }
        return found!!.getOrThrow()
    }

    private val handle
        get() = see(By.descContains(context.getString(R.string.a11y_divider)))

    /** Drags the divider until it has [share] of the window at its left. */
    private fun drag(share: Float) {
        val to = Point((device.displayWidth * share).toInt(), handle.visibleCenter.y)
        handle.drag(to)
    }

    /** Waits until the divider lies still with [share] of the window at its left. */
    private fun rests(share: Float, at: Snap) {
        soon("the divider rests at $at") {
            val near = kotlin.math.abs(handle.visibleCenter.x - device.displayWidth * share)
            Unit.takeIf { near < 3 }
        }
        assertEquals(at, now { divider.at })
    }

    /** Where the divider is the next time that the app starts. */
    private val kept
        get() = now { Divider(context.applicationContext as android.app.Application).at }

    private fun open(note: String): Job {
        val job = MainScope().launch(start = CoroutineStart.UNDISPATCHED) { stage.open(note) }
        stage.enter(View(panes.context).apply { tag = note })
        return job
    }

    /** The notes that are there to be seen, from the lowest to the highest. */
    private fun notes() = now { List(stage.childCount) { stage.getChildAt(it).tag } }

    @Test
    fun theDividerComesToRestAtTheNearestPlaceAndIsThereAgainLater() {
        show()
        rests(1 / 2f, Snap.Half)
        drag(.36f)
        rests(1 / 3f, Snap.Third)
        assertEquals(Snap.Third, kept)
        drag(.64f)
        rests(2 / 3f, Snap.TwoThirds)
        assertEquals(Snap.TwoThirds, kept)
    }

    @Test
    fun theBoardOnlyMakesWayForANote() {
        show()
        rests(1 / 2f, Snap.Half)
        // The very edge belongs to the gesture that goes back.
        drag(.06f)
        rests(1 / 3f, Snap.Third)
        now { open("note") }
        drag(.06f)
        soon("the note has the window to itself") {
            Unit.takeIf { now { divider.at } == Snap.Note }
        }
        assertTrue(now { stage.covers })
        // Without the note the board is back in sight, and stays there.
        now {
            stage.clear()
            divider.uncover()
            panes.turn()
        }
        rests(1 / 2f, Snap.Half)
        assertEquals(Snap.Half, kept)
    }

    @Test
    fun theBoardIsAtTheSideThatOneReadsFrom() {
        show(mirrored = true)
        rests(1 / 2f, Snap.Half)
        drag(.64f)
        rests(2 / 3f, Snap.Third)
        now { panes.step(on = true) }
        rests(1 / 2f, Snap.Half)
    }

    @Test
    fun aNoteThatOpensComesIntoSightAndThatIsNotKept() {
        show()
        now {
            divider.choose(Snap.Board)
            panes.turn()
        }
        now {
            divider.makeRoom()
            assertEquals(Snap.Note, divider.at)
        }
        assertEquals(Snap.Board, kept)
        now {
            divider.choose(Snap.TwoThirds)
            divider.makeRoom()
            assertEquals("there is room", Snap.TwoThirds, divider.at)
            divider.toggle()
            assertEquals(Snap.Note, divider.at)
            divider.toggle()
            assertEquals(Snap.TwoThirds, divider.at)
        }
    }

    @Test
    fun turningTheDeviceBringsNoNoteOverTheBoard() {
        show()
        now {
            divider.adapt(split = true, open = false)
            divider.choose(Snap.Board)
            assertFalse("it was out of sight", divider.adapt(split = false, open = true))
            assertTrue("it is the only one", divider.adapt(split = true, open = true))
            assertEquals(Snap.Note, divider.at)
        }
    }

    @Test
    fun thereAreAsManyColumnsAsThereIsRoomFor() {
        show()
        val columns =
            listOf(Snap.Third, Snap.Half, Snap.TwoThirds, Snap.Board).map { snap ->
                now {
                    divider.choose(snap)
                    panes.turn()
                    panes.columns
                }
            }
        // As Keep has them in a window that is 1280 dp wide.
        assertEquals(listOf(2, 3, 4, 6), columns)
    }

    @Test
    fun aNoteStaysInSightUntilTheNextOneHasFadedIn() {
        show()
        val empty = By.text(context.getString(R.string.pane_empty))
        see(empty)
        now { open("first") }
        soon("the first is there") {
            Unit.takeIf { now { stage.holds } && notes() == listOf("first") }
        }
        miss(empty)
        now {
            val first = stage.getChildAt(0)
            open("second")
            // What Compose does once the note that is open is another.
            stage.leave(first)
        }
        assertEquals(listOf("first", "second"), notes())
        soon("only the second is left") { Unit.takeIf { notes() == listOf("second") } }
        now { MainScope().launch(start = CoroutineStart.UNDISPATCHED) { stage.close() } }
        see(empty)
        assertFalse(now { stage.holds })
    }
}
