package dev.openkeep.android

import android.content.Context
import android.os.Build
import android.view.ContextThemeWrapper
import android.view.InflateException
import android.view.LayoutInflater
import android.widget.FrameLayout
import androidx.core.content.ContextCompat
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Only opening a layout tells whether this version of Android knows all that it names. */
class LayoutsTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

    /** What there is around this resource where it is shown. */
    private fun around(name: String, dark: Boolean) =
        when {
            !name.startsWith("widget") || name.startsWith("widget_setup") ->
                BoardContext(context, dark)
            // The rest of a widget lies in a layout that brings the theme along.
            name.startsWith("widget_row") || name == "widget_notes_body" ->
                ContextThemeWrapper(context, R.style.WidgetTheme)
            // The launcher shows widgets, and it knows nothing of the app's theme.
            else -> context
        }

    /** Tries [open] by day and by night on every resource of the [kind] that belongs to the app. */
    private fun check(kind: Class<*>, open: (Context, Int) -> Unit) {
        assertTrue("there is something to open", kind.fields.isNotEmpty())
        val failed = mutableListOf<String>()
        instrumentation.runOnMainSync {
            for (dark in listOf(false, true)) for (field in kind.fields) {
                val name = field.name
                val look = around(name, dark)
                try {
                    open(look, field.getInt(null))
                } catch (e: InflateException) {
                    failed += "$name: ${generateSequence<Throwable>(e) { it.cause }.last()}"
                } catch (e: android.content.res.Resources.NotFoundException) {
                    failed += "$name: $e"
                }
            }
        }
        assertEquals(emptyList<String>(), failed)
    }

    @Test
    fun everyLayoutOpens() =
        check(R.layout::class.java) { look, id ->
            LayoutInflater.from(look).inflate(id, FrameLayout(look))
        }

    @Test
    fun everyDrawableOpens() =
        check(R.drawable::class.java) { look, id -> ContextCompat.getDrawable(look, id) }

    /** With the same context the system makes the tip of a button and the bar over chosen text. */
    @Test
    fun theFontOfTheAppIsForItsOwnLayouts() =
        instrumentation.runOnMainSync {
            val look = BoardContext(context, dark = false)
            fun open(layout: Int) =
                LayoutInflater.from(look).inflate(layout, FrameLayout(look), false)
            assertTrue(open(R.layout.editor_label) is SansText)
            // Before Android 10 a view does not tell whose layout it is in.
            if (Build.VERSION.SDK_INT >= 29)
                assertFalse(open(android.R.layout.simple_list_item_1) is SansText)
        }
}
