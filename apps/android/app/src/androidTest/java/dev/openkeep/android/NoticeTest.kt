package dev.openkeep.android

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class NoticeTest {
    @get:Rule val ui = createComposeRule()

    private val notices = Notices()
    private var hosted by mutableStateOf(true)
    private val log = mutableListOf<String>()

    @Before
    fun host() {
        ui.mainClock.autoAdvance = false
        ui.setContent { MaterialTheme { if (hosted) NoticeHost(notices, 0.dp) } }
    }

    private fun show(text: String) =
        ui.runOnUiThread {
            notices.show(text, "Undo", shown = { log += "$text settled" }) { log += "$text undone" }
        }

    @Test
    fun aChangeSettlesOnlyOnceItsSnackbarIsUp() {
        show("First")
        ui.mainClock.advanceTimeBy(400)
        ui.onNodeWithText("First").assertExists()
        assertEquals(emptyList<String>(), log)
        ui.mainClock.advanceTimeBy(200)
        assertEquals(listOf("First settled"), log)
        // The next one waits for it to leave.
        show("Second")
        ui.mainClock.advanceTimeBy(150)
        ui.onNodeWithText("First").assertExists()
        ui.onNodeWithText("Second").assertDoesNotExist()
        ui.mainClock.advanceTimeBy(900)
        ui.onNodeWithText("First").assertDoesNotExist()
        ui.onNodeWithText("Second").assertIsDisplayed()
        assertEquals(listOf("First settled", "Second settled"), log)
        ui.mainClock.advanceTimeBy(7000)
        ui.onNodeWithText("Second").assertIsDisplayed()
        ui.mainClock.advanceTimeBy(1500)
        ui.onNodeWithText("Second").assertDoesNotExist()
    }

    @Test
    fun aSnackbarCutShortStillSettles() {
        show("First")
        ui.mainClock.advanceTimeBy(100)
        hosted = false
        ui.mainClock.advanceTimeBy(100)
        assertEquals(listOf("First settled"), log)
    }

    @Test
    fun undoActsAndSwipingTowardsTheEndDismisses() {
        show("First")
        ui.mainClock.advanceTimeBy(600)
        ui.onNodeWithText("Undo").performClick()
        ui.mainClock.advanceTimeBy(400)
        ui.onNodeWithText("First").assertDoesNotExist()
        assertEquals(listOf("First settled", "First undone"), log)
        show("Second")
        ui.mainClock.advanceTimeBy(600)
        ui.onNodeWithText("Second").performTouchInput { swipeLeft() }
        ui.mainClock.advanceTimeBy(700)
        ui.onNodeWithText("Second").assertIsDisplayed()
        ui.onNodeWithText("Second").performTouchInput { swipeRight() }
        ui.mainClock.advanceTimeBy(700)
        ui.onNodeWithText("Second").assertDoesNotExist()
    }
}
