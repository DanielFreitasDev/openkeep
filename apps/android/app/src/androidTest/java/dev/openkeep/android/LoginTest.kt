package dev.openkeep.android

import androidx.compose.runtime.Composable
import androidx.lifecycle.ViewModelProvider
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import org.junit.Assert.assertEquals
import org.junit.Test

class LoginTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun turningTheDeviceKeepsWhatIsEnteredAndLeavingForgetsIt() =
        Shown().use { shown ->
            lateinit var entry: SigningIn
            shown.scenario.onActivity {
                entry = ViewModelProvider(it)[SigningIn::class.java]
                entry.server = Server("http://notes.example", true, false, emptyList(), false)
                entry.form = Form.SignIn
            }
            // What is saved only comes back to the same place in the source.
            val login: @Composable () -> Unit = { Login {} }
            shown.content(content = login)
            val fields = By.clazz("android.widget.EditText")
            soon("both fields are there") { device.findObjects(fields).takeIf { it.size == 2 } }
                .zip(listOf("ann@example.com", "correct horse"))
                .forEach { (field, words) -> field.text = words }
            repeat(2) {
                shown.scenario.recreate()
                shown.content(content = login)
                see("ann@example.com")
                see("•".repeat("correct horse".length))
            }
            see(context.getString(R.string.login))
            assertEquals("correct horse", entry.password)
            shown.content {}
            miss("ann@example.com")
            assertEquals("", entry.password)
            assertEquals(Form.Server, entry.form)
        }
}
