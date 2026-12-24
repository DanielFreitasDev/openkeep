package dev.openkeep.android

import android.os.Build
import android.view.LayoutInflater
import android.widget.FrameLayout
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LayoutsTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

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
