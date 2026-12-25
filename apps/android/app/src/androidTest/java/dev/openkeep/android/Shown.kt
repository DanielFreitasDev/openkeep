package dev.openkeep.android

import android.app.Activity
import android.os.SystemClock
import android.view.View
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import org.json.JSONObject

/**
 * An empty activity to show part of the app in. Unlike in Compose's own test rule the clock is the
 * real one, which the motion of views needs.
 */
internal class Shown : AutoCloseable {
    val scenario: ActivityScenario<ComponentActivity> =
        ActivityScenario.launch(ComponentActivity::class.java)

    init {
        // As in the app. Before Android 15 no window is by itself.
        scenario.onActivity { it.enableEdgeToEdge() }
    }

    fun content(dark: Boolean = false, content: @Composable () -> Unit) {
        scenario.onActivity {
            it.setContent { MaterialTheme(openKeepColors(dark), content = content) }
        }
    }

    fun view(make: (BoardContext) -> View) {
        scenario.onActivity { it.setContentView(make(BoardContext(it, dark = false))) }
    }

    override fun close() = scenario.close()
}

/** The app around an open note, when nothing is to come of what the note asks of it. */
internal object Unheard : EditorEvents {
    override fun close() = Unit

    override fun up() = Unit

    override fun turn(page: String) = Unit

    override fun mutate(change: String) = Unit

    override fun toggleList() = Unit

    override fun fold(on: Boolean) = Unit

    override fun finish() = Unit

    override fun createLabel(name: String) = JSONObject()
}

private val instrumentation = InstrumentationRegistry.getInstrumentation()

internal val device: UiDevice by lazy { UiDevice.getInstance(instrumentation) }

/** Whether this device shows an open note beside the board. A phone shows it over the board. */
internal val sideBySide
    get() = instrumentation.targetContext.resources.getBoolean(R.bool.board_beside_note)

/** Asks [look] again and again until it has an answer. Fails when that takes too long. */
internal fun <T> soon(what: Any, look: () -> T?): T {
    val end = SystemClock.uptimeMillis() + 10_000
    while (true) {
        // Compose tells only screen readers what changed. This forgets what the tests saw before.
        instrumentation.uiAutomation.run { serviceInfo = serviceInfo }
        look()?.let {
            return it
        }
        if (SystemClock.uptimeMillis() > end) throw AssertionError("Not so: $what")
        SystemClock.sleep(50)
    }
}

internal fun see(what: BySelector): UiObject2 =
    soon("$what is on the screen") { device.findObject(what) }

internal fun see(text: String) = see(By.text(text))

/** Has the field [what] say [text], also if it is made anew just then. */
internal fun write(what: BySelector, text: String) =
    soon("$what says $text") {
        try {
            device.findObject(what)?.also { it.text = text }
        } catch (_: StaleObjectException) {
            null
        }
    }

/** What [look] finds in the activity. */
internal fun <A : Activity, T> ActivityScenario<A>.ask(look: (A) -> T): T {
    var found: Result<T>? = null
    onActivity { found = runCatching { look(it) } }
    return checkNotNull(found).getOrThrow()
}

/** Waits until the keyboard has come, or gone. */
internal fun <A : Activity> ActivityScenario<A>.keyboard(on: Boolean) =
    soon(if (on) "a keyboard" else "no keyboard") {
        var there = !on
        onActivity {
            val insets = ViewCompat.getRootWindowInsets(it.window.decorView)
            there = insets?.isVisible(WindowInsetsCompat.Type.ime()) == true
        }
        Unit.takeIf { there == on }
    }

internal fun miss(what: BySelector) =
    soon("$what has left the screen") { if (device.hasObject(what)) null else Unit }

internal fun miss(text: String) = miss(By.text(text))
