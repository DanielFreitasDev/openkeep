package dev.openkeep.android

import android.view.View
import android.view.ViewGroup
import androidx.coordinatorlayout.widget.CoordinatorLayout
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class NoticeTest {
    private val shown = Shown()
    private val notices = Notices()
    private lateinit var host: ViewGroup
    private val log = mutableListOf<String>()

    @Before
    fun host() {
        shown.view { context -> CoordinatorLayout(context).also { host = it } }
        notices.onBoard { host }
    }

    @After fun close() = shown.close()

    private fun bar(text: String): View? =
        List(host.childCount, host::getChildAt).find { bar ->
            ArrayList<View>()
                .also { bar.findViewsWithText(it, text, View.FIND_VIEWS_WITH_TEXT) }
                .isNotEmpty()
        }

    private fun show(vararg texts: String) =
        shown.scenario.onActivity {
            for (text in texts) notices.show(
                text,
                "Undo",
                shown = { log += if (bar(text)?.alpha == 1f) "$text is up" else "$text settled" },
            ) {
                log += "$text undone"
            }
        }

    private fun logged(vararg entries: String) {
        soon("${entries.size} things happened") { if (log.size < entries.size) null else Unit }
        assertEquals(entries.toList(), log)
    }

    @Test
    fun aChangeShowsOnlyOnceItsSnackbarHasFadedIn() {
        show("First")
        assertTrue(log.isEmpty())
        logged("First is up")
        show("Second")
        assertEquals("the second one waits for the first to leave", 1, log.size)
        logged("First is up", "Second is up")
        miss("First")
        see("Second")
    }

    @Test
    fun aSnackbarThatNeverGetsItsTurnStillLetsItsChangeShow() {
        show("First", "Second", "Third")
        logged("First settled", "Second settled", "Third is up")
        miss("Second")
    }

    @Test
    fun aSnackbarCutShortStillLetsItsChangeShow() {
        show("First")
        shown.view(::View)
        logged("First settled")
    }

    @Test
    fun undoActsAndASwipeTowardsTheEndDismisses() {
        show("First")
        see("Undo").click()
        logged("First is up", "First undone")
        miss("First")
        log.clear()
        show("Second")
        logged("Second is up")
        see("Second").swipe(Direction.LEFT, .8f)
        see("Second").swipe(Direction.RIGHT, .8f)
        miss("Second")
    }

    @Test
    fun aLastingOneReturnsAfterAnyOtherUntilItIsReleased() {
        shown.scenario.onActivity { notices.hold("Lasting") }
        see("Lasting")
        show("First")
        see("First")
        miss("Lasting")
        shown.scenario.onActivity { notices.leave() }
        miss("First")
        see("Lasting")
        shown.scenario.onActivity { notices.release() }
        miss("Lasting")
        assertTrue(device.findObjects(By.text("First")).isEmpty())
    }
}
