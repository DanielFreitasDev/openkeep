package dev.openkeep.android

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import org.json.JSONObject
import org.junit.*

class BoardTest {
    @get:Rule val ui = createComposeRule()

    @Test
    fun searchAndMultiSelectExposeLabelsAndTouchTargets() {
        Assume.assumeTrue(InstrumentationRegistry.getArguments().getString("lab") == "true")
        val c = InstrumentationRegistry.getInstrumentation().targetContext
        val data = JSONObject(File(c.filesDir, "account2.json").readText())
        val a =
            Account.signIn(
                c,
                "http://127.0.0.1:18760",
                data.getString("email"),
                data.getString("password"),
            )
        val notes =
            listOf(newNote().put("title", "Blue hour"), newNote(true).put("title", "Lemon cake"))
        var created: JSONObject? = null
        val archived = mutableListOf<String>()
        var chosen by mutableStateOf(emptySet<String>())
        // The launch lockup hides the search hint for its first 1.5 s; this test is about the board.
        LaunchLockup.shown = true
        ui.setContent {
            MaterialTheme {
                Board(
                    a,
                    notes,
                    emptyList(),
                    chosen,
                    { chosen = it },
                    {},
                    { note, _ -> created = note },
                    {},
                    {},
                    {},
                    false,
                    0,
                    {},
                    swipeArchive = { archived.add(it.id) },
                )
            }
        }
        ui.onNodeWithContentDescription(c.getString(R.string.create))
            .assertHasClickAction()
            .assertIsDisplayed()
        ui.onNodeWithContentDescription(c.getString(R.string.create)).performTouchInput { longClick() }
        ui.onNodeWithText(c.getString(R.string.checklist)).performClick()
        ui.runOnIdle { Assert.assertEquals("list", created?.getString("type")) }

        ui.onNodeWithText(c.getString(R.string.search)).performClick()
        ui.onNodeWithText(c.getString(R.string.search_lists)).performClick()
        ui.onNodeWithText("Blue hour").assertDoesNotExist()
        ui.onNodeWithText("Lemon cake").assertIsDisplayed()
        ui.onNodeWithContentDescription(c.getString(R.string.a11y_navigate_up)).performClick()

        ui.onNodeWithText(c.getString(R.string.search)).performClick()
        ui.onNode(hasSetTextAction()).performTextInput("Lemon")
        ui.onNodeWithText("Blue hour").assertDoesNotExist()
        ui.onNodeWithText("Lemon cake").assertIsDisplayed()
        ui.onNodeWithContentDescription(c.getString(R.string.a11y_navigate_up)).performClick()
        ui.onNodeWithText("Lemon cake").performTouchInput { swipeLeft() }
        ui.runOnIdle { Assert.assertEquals(listOf(notes.last().id), archived) }

        ui.onNodeWithText("Blue hour").performTouchInput { longClick() }
        ui.onNodeWithText("Blue hour").assertIsSelected()
        ui.onNodeWithText("Lemon cake").performClick()
        ui.runOnIdle { Assert.assertEquals(2, chosen.size) }
        ui.onNodeWithContentDescription(c.getString(R.string.ed_pin)).assertHasClickAction()
    }
}
