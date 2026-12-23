package dev.openkeep.android

import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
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
}
