package dev.openkeep.android

import android.app.ActivityManager
import android.view.KeyEvent
import android.view.View
import androidx.lifecycle.Lifecycle
import androidx.recyclerview.widget.RecyclerView
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.Direction
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assume.assumeFalse
import org.junit.Test

/** The whole app, signed in to the lab's server. */
class WorkspaceTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    private fun button(id: Int) = By.desc(context.getString(id))

    @Test
    fun turningTheDeviceKeepsTheSelectionAndTheOrdersOnOffer() {
        assumeFalse(sideBySide)
        val note = newNote().put("title", "Turned over")
        login().db.save(note)
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            see(By.descContains("Turned over. ")).longClick()
            see(button(R.string.ed_pin))
            // The second time what is kept has been through the first.
            repeat(2) {
                app.recreate()
                see(button(R.string.ed_pin))
            }
            see(button(R.string.ed_close)).click()
            miss(button(R.string.ed_pin))
            see(button(R.string.sort)).click()
            see(context.getString(R.string.sort_by))
            repeat(2) {
                app.recreate()
                see(context.getString(R.string.sort_by))
            }
            device.pressBack()
            miss(context.getString(R.string.sort_by))
        }
        login().forget(note)
    }

    @Test
    fun turningTheDeviceKeepsTheMenuOfTheButton() {
        login()
        val kind = context.getString(R.string.audio)
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            see(button(R.string.create)).click()
            see(kind)
            repeat(2) {
                app.recreate()
                see(kind)
            }
            device.pressBack()
            miss(kind)
        }
    }

    @Test
    fun turningTheDeviceKeepsTheNotesOnTheScreen() {
        val note = newNote().put("title", "Turned with a color").put("color", "coral")
        login().db.save(note)
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            see(By.descContains("Turned with a color. ")).longClick()
            see(button(R.string.board_color)).click()
            val coral = context.resources.getStringArray(R.array.color_names)[1]
            val marked = By.desc(context.getString(R.string.ed_color_swatch_selected, coral))
            see(marked)
            app.recreate()
            val cards =
                app.ask { it.findViewById<RecyclerView>(R.id.board_list).adapter?.itemCount }
            assertNotEquals("they need not be read again", 0, cards)
            see(marked)
        }
        login().forget(note)
    }

    /** Waits until the app asks for its notes, and leaves that without an answer. */
    private fun ServerSocket.askedForNotes(): Socket {
        while (true) {
            val socket = accept()
            val request = socket.getInputStream().bufferedReader().readLine().orEmpty()
            if ("/api/notes?" in request) return socket
            socket.close()
        }
    }

    @Test
    fun turningTheDeviceGoesOnWaitingForTheFirstNotes() {
        ServerSocket(0).use { server ->
            server.soTimeout = 10_000
            val url = "http://127.0.0.1:${server.localPort}"
            val user = "${UUID.randomUUID()}"
            val grant = obj("access" to "none", "until" to Long.MAX_VALUE)
            val account = Account.connected(context, url, user, "late@example.com", grant)
            try {
                ActivityScenario.launch(MainActivity::class.java).use { app ->
                    server.askedForNotes().use {
                        see(context.getString(R.string.downloading_notes))
                        app.recreate()
                    }
                    // The window before has given up, and this one asks in its turn.
                    server.askedForNotes().use {
                        see(context.getString(R.string.downloading_notes))
                        device.waitForIdle()
                        assertFalse(device.hasObject(By.text(context.getString(R.string.empty))))
                    }
                    see(context.getString(R.string.empty))
                }
            } finally {
                account.logout()
            }
        }
    }

    @Test
    fun aNoteFromOutsideLeadsToTheLabelsOverItsBoard() {
        // Nobody listens there.
        val grant = obj("access" to "none", "until" to Long.MAX_VALUE)
        val account =
            Account.connected(context, "http://127.0.0.1:9", "${UUID.randomUUID()}", "l@l", grant)
        val note = newNote().put("title", "In want of a label")
        try {
            account.db.save(note)
            repeat(LABELS_MAX) { account.db.createLabel("Label $it") }
            ActivityScenario.launch<MainActivity>(noteIntent(context, note.id)).use { app ->
                see(context.getString(R.string.ed_note)).click()
                app.keyboard(on = true)
                InstrumentationRegistry.getInstrumentation().sendStringSync("#one")
                see(context.getString(R.string.ed_suggest_label, "one")).click()
                see(context.getString(R.string.label_view)).click()
                see(context.getString(R.string.edit_labels_title))
                see("Label 0")
                device.pressBack()
                see("In want of a label")
            }
        } finally {
            account.logout()
        }
    }

    @Test
    fun whoeverHasKeysBeginsAtTheSearch() {
        login()
        InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            soon("the search bar has the focus") {
                true.takeIf { app.ask { it.currentFocus?.id } == R.id.board_search_bar }
            }
        }
        InstrumentationRegistry.getInstrumentation().setInTouchMode(true)
    }

    @Test
    fun turningTheDeviceBringsTheKeyboardBackToASearch() {
        login()
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            see(context.getString(R.string.search)).click()
            app.keyboard(on = true)
            // It goes away, but the field is still the one to type in.
            device.pressBack()
            app.keyboard(on = false)
            app.recreate()
            app.keyboard(on = true)
            // Whoever is done typing has it out of the way from then on.
            device.pressEnter()
            app.keyboard(on = false)
            app.recreate()
            assertFalse(see(By.clazz("android.widget.EditText")).isFocused)
            app.keyboard(on = false)
        }
    }

    @Test
    fun turningTheDeviceKeepsTheDrawerOpenUnlessTheNoteIsBeside() {
        login()
        val row = context.getString(R.string.new_label)
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            see(button(R.string.a11y_drawer_open)).click()
            see(row)
            app.recreate()
            if (!sideBySide) {
                see(row)
                device.pressBack()
            }
            miss(row)
            see(button(R.string.a11y_drawer_open))
        }
    }

    @Test
    fun whatIsMovedGoesToTheTopInItsOrderAndUndoPutsItBack() {
        val account = login()
        val word = "Place " + UUID.randomUUID().toString().take(8)
        for (name in listOf("three", "two", "one")) account.db.save(
            newNote().put("title", "$word $name").placeAbove(account.db.notes())
        )
        fun all() = account.db.notes().filter { word in it.getString("title") }
        fun card(name: String) = By.descContains("$word $name. ")
        /** Waits until these are the notes from top to bottom, whether pinned or not. */
        fun placed(vararg names: String, all: (JSONObject) -> Boolean = { true }) =
            soon(names.joinToString()) {
                val now = all().sortedWith(byPosition)
                val expected = names.map { "$word $it" }
                Unit.takeIf { now.map { it.getString("title") } == expected && now.all(all) }
            }
        ActivityScenario.launch(MainActivity::class.java).use {
            placed("one", "two", "three")
            // In whichever order they are chosen.
            see(card("three")).longClick()
            see(card("two")).click()
            see(button(androidx.appcompat.R.string.abc_action_menu_overflow_description)).click()
            see(context.getString(R.string.archive)).click()
            placed("two", "three", "one")
            see(context.getString(R.string.ed_undo)).click()
            placed("one", "two", "three") { !it.optBoolean("archived") }
            see(card("three")).longClick()
            see(card("two")).click()
            see(button(R.string.ed_pin)).click()
            placed("two", "three", "one")
            // The pin of an open note leaves it where it is.
            see(card("one")).click()
            see(button(R.string.ed_pin)).click()
            placed("two", "three", "one") { it.optBoolean("pinned") }
            see(button(R.string.ed_unpin)).click()
            // What is pinned already stays below what now is as well.
            if (!sideBySide) see(button(R.string.a11y_navigate_up)).click()
            see(card("one")).longClick()
            see(card("two")).click()
            see(button(R.string.ed_pin)).click()
            placed("one", "two", "three") { it.optBoolean("pinned") }
        }
        for (note in all()) account.forget(note)
    }

    @Test
    fun keysPressedOnAnotherScreenAreNotForTheNoteUnderIt() {
        val note = newNote().put("title", "Covered")
        login().db.save(note)
        ActivityScenario.launch(MainActivity::class.java).use {
            see(By.descContains("Covered. ")).click()
            see(button(R.string.a11y_action)).click()
            see(context.getString(R.string.labels)).click()
            see(context.getString(R.string.enter_label_name))
            device.pressKeyCode(KeyEvent.KEYCODE_F, KeyEvent.META_CTRL_ON)
            see(button(R.string.ed_back)).click()
            see(button(R.string.a11y_action))
            miss(By.res(context.packageName, "editor_find"))
            // The note has its keys back.
            device.pressKeyCode(KeyEvent.KEYCODE_F, KeyEvent.META_CTRL_ON)
            see(By.res(context.packageName, "editor_find"))
        }
        login().forget(note)
    }

    @Test
    fun turningTheDeviceKeepsThePeopleOfANoteOnTheScreen() {
        val note = newNote().put("title", "Turned with people")
        login().db.save(note)
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            see(By.descContains("Turned with people. ")).click()
            see(button(R.string.ed_collaborator)).click()
            write(By.res(context.packageName, "collab_who"), "carla@example.com, do")
            repeat(2) {
                see("carla@example.com")
                app.recreate()
            }
            see("carla@example.com")
            see("do")
        }
        login().forget(note)
    }

    @Test
    fun whoSignsOutOfOneAccountGoesOnWithTheNext() {
        login(1)
        val used = login(2)
        assertEquals(used.key, Account.active(context))
        ActivityScenario.launch(MainActivity::class.java).use {
            see(disc()).click()
            see(context.getString(R.string.account_menu_manage)).click()
            see(context.getString(R.string.logout)).click()
            val next =
                soon("another account is in use") {
                    Account.active(context)?.takeIf { it != used.key }
                }
            see(button(R.string.create))
            see(disc(Account.saved(context).single { it.key == next }))
        }
    }

    @Test
    fun theDiscGoesOnWithTheOtherAccounts() {
        val (first, second) = listOf(login(1), login(2)).sortedBy { it.email }
        Account.select(context, first.key)
        ActivityScenario.launch(MainActivity::class.java).use {
            see(disc(first)).swipe(Direction.DOWN, 1f, 1_000)
            see(disc(second)).swipe(Direction.UP, 1f, 1_000)
            see(disc(first)).click()
            see(By.res(context.packageName, "account_menu_rest"))
                .findObject(By.textStartsWith(second.name ?: second.email))
                .click()
            see(disc(second))
            assertEquals(second.key, Account.active(context))
        }
    }

    @Test
    fun turningTheDeviceKeepsTheAccountsFolded() {
        val account = login()
        val add = context.getString(R.string.account_menu_add)
        ActivityScenario.launch(MainActivity::class.java).use { app ->
            see(disc(account)).click()
            see(add)
            see(By.res(context.packageName, "account_menu_current")).click()
            miss(add)
            // The second time what is kept has been through the first.
            repeat(2) {
                app.recreate()
                see(By.descContains(context.getString(R.string.account_menu_unfold)))
                miss(add)
            }
            see(button(R.string.ed_close)).click()
            see(disc(account)).click()
            see(add)
        }
    }

    @Test
    fun whoOpensANoteFromOutsideGoesBackThere() {
        assumeFalse(sideBySide)
        val account = login()
        val note = newNote().put("title", "From outside")
        account.db.save(note)
        ActivityScenario.launch<MainActivity>(noteIntent(context, note.id)).use { app ->
            // The second time what is kept has been through the first.
            repeat(2) {
                see("From outside")
                app.onActivity { assertNull("a board", it.findViewById<View>(R.id.board_list)) }
                app.recreate()
            }
            write(By.res(context.packageName, "editor_title"), "Written at last")
            soon("the app is left") {
                // The first time only the keyboard goes.
                device.pressBack()
                Unit.takeIf { app.state == Lifecycle.State.DESTROYED }
            }
        }
        soon("nothing is lost") {
            account.db.notes().find {
                it.id == note.id && it.optString("title") == "Written at last"
            }
        }
        account.forget(note)
    }

    @Test
    fun theArrowOfANoteFromOutsideLeadsToWhereTheNoteIs() {
        assumeFalse(sideBySide)
        val account = login()
        val note = newNote().put("title", "Put away").put("archived", true)
        account.db.save(note)
        ActivityScenario.launch<MainActivity>(noteIntent(context, note.id)).use {
            see("Put away")
            see(button(R.string.a11y_navigate_up)).click()
            see(context.getString(R.string.archive))
            see(By.descContains("Put away. "))
        }
        account.forget(note)
    }

    @Test
    fun onlyANoteThatWasJustMadeGoesForBeingBlank() {
        assumeFalse(sideBySide)
        val account = login()
        val label = account.db.createLabel("Blank " + UUID.randomUUID().toString().take(8))
        val old = newNote().put("labelIds", JSONArray().put(label.id))
        account.db.save(old)
        val card = By.descContains(context.getString(R.string.card_label, label.name))
        ActivityScenario.launch(MainActivity::class.java).use {
            repeat(2) {
                see(card).click()
                see(button(R.string.a11y_navigate_up)).click()
            }
            see(card)
        }
        val new = newNoteIntent(context, "text", label = label.id)
        ActivityScenario.launch<MainActivity>(new).use {
            see(button(R.string.a11y_navigate_up)).click()
            see(context.getString(R.string.empty_note_discarded))
        }
        val left = account.db.notes().filter { label.id in it.ids() && !it.optBoolean("purge") }
        assertEquals(listOf(old.id), left.map { it.id })
        account.forget(old)
        account.db.deleteLabel(label.id)
    }

    @Test
    fun aNoteIsOpenInOnlyOneWindow() {
        val account = login()
        val note = newNote().put("title", "Wanted twice")
        account.db.save(note)
        val wide = sideBySide
        ActivityScenario.launch<MainActivity>(noteIntent(context, note.id)).use { first ->
            see("Wanted twice")
            first.onActivity { it.startActivity(windowIntent(it, note.id)) }
            see(context.getString(R.string.closed_elsewhere))
            see("Wanted twice")
            // Side by side the first window goes on with its board.
            if (wide) see(disc(account))
            else
                soon("the first window is gone") {
                    Unit.takeIf { first.state == Lifecycle.State.DESTROYED }
                }
        }
        val tasks = context.getSystemService(ActivityManager::class.java).appTasks
        tasks.forEach { it.finishAndRemoveTask() }
        account.forget(note)
    }

    @Test
    fun whatWasSaidOfASectionGoesWithIt() {
        val account = login()
        val note = newNote().put("title", "Soon in the archive").placeAbove(account.db.notes())
        account.db.save(note)
        ActivityScenario.launch(MainActivity::class.java).use {
            see(By.descContains("Soon in the archive. ")).longClick()
            see(button(androidx.appcompat.R.string.abc_action_menu_overflow_description)).click()
            see(context.getString(R.string.archive)).click()
            val said = context.resources.getQuantityString(R.plurals.notes_archived, 1)
            see(said)
            see(button(R.string.a11y_drawer_open)).click()
            // The labels above it may fill the screen.
            val rows = By.res(context.packageName, "board_drawer_rows")
            see(rows).scroll(Direction.DOWN, 1f)
            see(context.getString(R.string.archive)).click()
            see(By.descContains("Soon in the archive. "))
            // It would be there for eight seconds.
            assertFalse(device.hasObject(By.text(said)))
        }
        account.forget(note)
    }

    /** What opens the accounts, once [account] is the one in use. */
    private fun disc(account: Account? = null): BySelector {
        val who = account?.let { context.signedInAs(it) + "\n" }.orEmpty()
        return By.descContains(who + context.getString(R.string.a11y_account))
    }
}
