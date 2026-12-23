package dev.openkeep.android

import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import org.junit.Assert.assertEquals
import org.junit.Test

/** The whole app, signed in to the lab's server. */
class WorkspaceTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    private fun button(id: Int) = By.desc(context.getString(id))

    @Test
    fun turningTheDeviceKeepsTheSelectionAndTheOrdersOnOffer() {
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
        login().db.save(note.put("purge", true).put("discard", true))
    }

    @Test
    fun whoSignsOutOfOneAccountGoesOnWithTheNext() {
        val (first, second) = listOf(1, 2).map { login(it) }
        assertEquals(second.key, Account.active(context))
        ActivityScenario.launch(MainActivity::class.java).use {
            see(button(R.string.a11y_account)).click()
            see(context.getString(R.string.logout)).click()
            soon("the other account is in use") {
                Account.active(context).takeIf { it == first.key }
            }
            see(button(R.string.create))
            see(button(R.string.a11y_account)).click()
            see(first.email)
        }
    }
}
