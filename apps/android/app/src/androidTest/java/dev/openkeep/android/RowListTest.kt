package dev.openkeep.android

import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.core.view.children
import androidx.core.view.updateLayoutParams
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test

class RowListTest {
    private val shown = Shown()
    private lateinit var list: RowList

    @After fun close() = shown.close()

    /** A small view, and after it one that is twice as wide. */
    private class Two(place: Int) : RowList.Row(place) {
        override fun create(parent: ViewGroup) =
            LinearLayout(parent.context).apply {
                addView(View(context), WIDE, TALL)
                addView(View(context), 2 * WIDE, TALL)
            }

        override fun bind(view: View) = Unit
    }

    @Test
    fun aRowThatComesBackStillFollowsTheWayOneReads() {
        show(rows = 9, sight = 6 * TALL)
        shown.scenario.onActivity { list.layoutDirection = View.LAYOUT_DIRECTION_RTL }
        // As there is less room and then more again, rows take over the views of others.
        for (seen in listOf(6, 2, 6)) {
            shown.scenario.onActivity { list.updateLayoutParams { height = seen * TALL } }
            val starts =
                soonHas("$seen rows") {
                    val rows = list.children.map { it as ViewGroup }.toList()
                    rows.takeIf { it.size == seen }?.map { it.width - it.getChildAt(0).right }
                }
            assertEquals(List(seen) { 0 }, starts)
        }
    }

    @Test
    fun theWayToARowGetsLongerWhenTheKeyboardComesUpMeanwhile() {
        show(rows = 20, sight = 4 * TALL + TALL / 2)
        val row = soonHas("a row that shows in part") { list.view(4)?.takeIf { it.isLaidOut } }
        shown.scenario.onActivity {
            row.requestRectangleOnScreen(Rect(0, 0, WIDE, TALL), false)
            list.updateLayoutParams { height = 2 * TALL }
        }
        soonHas("all of the row shows") { Unit.takeIf { list.scrollY == 3 * TALL } }
    }

    /** A list of so many [rows] with so much of it in [sight]. */
    private fun show(rows: Int, sight: Int) =
        shown.view { look ->
            list = RowList(look, null)
            list.show(List(rows, ::Two))
            FrameLayout(look).apply { addView(list, MATCH_PARENT, sight) }
        }

    private fun <T> soonHas(what: String, look: () -> T?) =
        soon(what) {
            var found: T? = null
            shown.scenario.onActivity { found = look() }
            found
        }

    private companion object {
        const val WIDE = 40
        const val TALL = 200
    }
}
