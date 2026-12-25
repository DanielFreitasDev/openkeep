package dev.openkeep.android

import android.app.Application
import android.view.KeyEvent
import android.view.View
import androidx.core.content.edit
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiObject2
import java.util.UUID
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test

/**
 * The whole app with an open note beside the board. This takes a tablet, or an emulator that has
 * been made to look like one: `wm size 2560x1600` and `wm density 320`.
 */
class TabletTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val word = "Pane " + UUID.randomUUID().toString().take(8)
    private lateinit var account: Account

    private fun words(id: Int) = context.getString(id)

    private fun button(id: Int) = By.desc(words(id))

    private fun card(name: String) = By.descContains("$word $name. ")

    private fun title(name: String) =
        By.res(context.packageName, "editor_title").text("$word $name")

    private fun notes() = account.db.notes().filter { word in it.getString("title") }

    private fun note(name: String): JSONObject =
        notes().single { it.getString("title") == "$word $name" }

    @Before
    fun prepare() {
        assumeTrue(sideBySide)
        account = login()
        Account.prefs(context).edit(commit = true) { remove("divider") }
        for (name in listOf("two", "one")) account.db.save(
            newNote().put("title", "$word $name").placeAbove(account.db.notes())
        )
    }

    @After
    fun tidy() {
        if (::account.isInitialized) for (note in notes()) account.forget(note)
    }

    private fun app(use: (ActivityScenario<MainActivity>) -> Unit) =
        ActivityScenario.launch(MainActivity::class.java).use(use)

    private fun act(id: Int): UiObject2 {
        see(button(androidx.appcompat.R.string.abc_action_menu_overflow_description)).click()
        return see(words(id))
    }

    @Test
    fun aNoteTakesThePlaceOfAnotherAndTheBoardStaysInReach() = app { app ->
        see(card("one")).click()
        see(title("one"))
        see(card("two")).click()
        see(title("two"))
        miss(title("one"))
        app.recreate()
        see(title("two"))
        device.pressBack()
        see(words(R.string.pane_empty))
        see(card("two"))
    }

    @Test
    fun aNoteCanHaveTheWindowToItself() = app {
        see(card("one")).click()
        see(button(R.string.pane_full)).click()
        see(button(R.string.pane_dual))
        miss(card("two"))
        // To close it brings the board back, and with that the pane beside it.
        device.pressBack()
        see(card("two"))
        see(words(R.string.pane_empty))
        assertEquals(Snap.Half, Divider(context.applicationContext as Application).at)
    }

    @Test
    fun theSelectionAndTheOpenNoteAreNotTheSame() = app {
        see(card("one")).click()
        see(title("one"))
        see(card("two")).longClick()
        see(button(R.string.ed_close))
        // What the note is asked for is not for those that are chosen, and leaves them chosen.
        see(button(R.string.ed_pin).hasAncestor(By.res(context.packageName, "editor_toolbar")))
            .click()
        soon("only the open note is pinned") {
            Unit.takeIf { note("one").optBoolean("pinned") && !note("two").optBoolean("pinned") }
        }
        see(button(R.string.ed_close))
        act(R.string.archive).click()
        soon("only the chosen one is archived") {
            Unit.takeIf {
                note("two").optBoolean("archived") && !note("one").optBoolean("archived")
            }
        }
        miss(button(R.string.ed_close))
        see(title("one"))
    }

    private fun ActivityScenario<MainActivity>.seeFocusOnCard() =
        soon("a card has the focus") {
            var view: View? = null
            onActivity { view = it.currentFocus }
            view as? BoardCard
        }

    /** On a real keyboard, that is. */
    @Test
    fun whoeverOpensANoteByAKeyStaysOnItsCard() = app { app ->
        see(words(R.string.search)).click()
        soon("the field has the focus") {
            Unit.takeIf { see(By.clazz("android.widget.EditText")).isFocused }
        }
        device.pressKeyCode(KeyEvent.KEYCODE_P)
        see(card("one"))
        device.pressEnter()
        miss(words(R.string.pane_empty))
        app.seeFocusOnCard()
        device.pressBack()
        see(words(R.string.pane_empty))
        app.seeFocusOnCard()
    }

    @Test
    fun whoeverWroteInANoteWithKeysGoesOnFromACard() = app { app ->
        see(card("one")).click()
        see(title("one")).click()
        app.keyboard(on = true)
        device.pressKeyCode(KeyEvent.KEYCODE_X)
        see(title("onex"))
        device.pressBack()
        app.keyboard(on = false)
        device.pressBack()
        see(words(R.string.pane_empty))
        app.seeFocusOnCard()
    }

    @Test
    fun whatPutsTheOpenNoteAwayFromTheBoardClosesIt() = app {
        see(card("one")).click()
        see(title("one"))
        see(card("one")).longClick()
        act(R.string.archive).click()
        see(words(R.string.pane_empty))
        see(words(R.string.ed_undo)).click()
        see(card("one"))
        miss(title("one"))
    }

    @Test
    fun aScreenOverBothIsLeftByATouchBesideIt() = app {
        see(card("one")).click()
        see(button(R.string.a11y_action)).click()
        see(words(R.string.labels)).click()
        see(words(R.string.enter_label_name))
        device.click(device.displayWidth - 40, device.displayHeight / 2)
        miss(words(R.string.enter_label_name))
        see(title("one"))
    }
}
