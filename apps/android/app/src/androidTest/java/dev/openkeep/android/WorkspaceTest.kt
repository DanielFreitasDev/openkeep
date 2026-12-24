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
        login().forget(note)
    }

    @Test
    fun whoSignsOutOfOneAccountGoesOnWithTheNext() {
        login(1)
        val used = login(2)
        assertEquals(used.key, Account.active(context))
        ActivityScenario.launch(MainActivity::class.java).use {
            see(button(R.string.a11y_account)).click()
            see(context.getString(R.string.logout)).click()
            val next =
                soon("another account is in use") {
                    Account.active(context)?.takeIf { it != used.key }
                }
            see(button(R.string.create))
            see(button(R.string.a11y_account)).click()
            see(Account.saved(context).single { it.key == next }.email)
        }
    }
}
