package dev.openkeep.android

import android.content.Context
import android.graphics.drawable.ColorDrawable
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.PopupWindow
import android.widget.TextView
import androidx.annotation.StringRes
import androidx.core.view.AccessibilityDelegateCompat
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat.CollectionInfoCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat.CollectionItemInfoCompat
import com.google.android.material.R.attr.colorOnSecondaryContainer
import com.google.android.material.R.attr.colorSecondaryContainer
import com.google.android.material.R.attr.colorSurfaceContainer
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.button.MaterialButton

/** The numbers the app keeps the chosen order of the notes under. */
internal object NoteOrder {
    const val CUSTOM = 0
    const val EDITED = 1
    const val CREATED = 2

    /** One of OpenKeep's own, which Settings turns on. */
    const val TITLE = 3
}

/**
 * Keep's orders for the notes: a menu under [anchor] where the screen is wide, a sheet elsewhere.
 * Choosing a date again turns its order around, which the arrow in front of it shows. [gone] runs
 * when they have left the screen, with or without a choice.
 */
internal class SortOffer(
    private val context: Context,
    anchor: View?,
    private val order: Int,
    private val ascending: Boolean,
    private val gone: () -> Unit,
    private val choose: (order: Int, ascending: Boolean) -> Unit,
) {
    val close: () -> Unit

    init {
        val menu = context.resources.getBoolean(R.bool.board_sort_menu)
        val layout = if (menu) R.layout.board_sort_menu else R.layout.board_sort_sheet
        val view = LayoutInflater.from(context).inflate(layout, null) as ViewGroup
        close = if (menu) showMenu(view, checkNotNull(anchor)) else showSheet(view)
        ViewCompat.setAccessibilityDelegate(
            view,
            describe {
                val single = CollectionInfoCompat.SELECTION_MODE_SINGLE
                setCollectionInfo(CollectionInfoCompat.obtain(3, 1, false, single))
            },
        )
        view.offer(R.id.sort_custom, 0, NoteOrder.CUSTOM, null)
        view.offer(
            R.id.sort_created,
            1,
            NoteOrder.CREATED,
            if (ascending) R.string.created_up else R.string.created_down,
        )
        view.offer(
            R.id.sort_edited,
            2,
            NoteOrder.EDITED,
            if (ascending) R.string.edited_up else R.string.edited_down,
        )
    }

    private fun showMenu(view: View, anchor: View): () -> Unit {
        val popup = PopupWindow(context)
        popup.contentView = view
        popup.isFocusable = true
        popup.elevation = 3 * context.resources.displayMetrics.density
        popup.setBackgroundDrawable(ColorDrawable(context.themeColor(colorSurfaceContainer)))
        popup.animationStyle = android.R.style.Animation_Dialog
        popup.setOnDismissListener { gone() }
        popup.showAsDropDown(anchor)
        return popup::dismiss
    }

    private fun showSheet(view: View): () -> Unit {
        val sheet = BottomSheetDialog(context)
        sheet.setContentView(view)
        view.findViewById<TextView>(R.id.sort_title).keepType(16f, 500)
        sheet.setOnDismissListener { gone() }
        sheet.show()
        return sheet::dismiss
    }

    /** Prepares the button for one order. [spoken] names it along with the way it now runs. */
    private fun View.offer(id: Int, row: Int, value: Int, @StringRes spoken: Int?) {
        val button: MaterialButton = findViewById(id)
        val chosen = value == order
        button.keepType(16f)
        if (chosen) {
            button.setIconResource(
                when {
                    value == NoteOrder.CUSTOM -> R.drawable.board_check
                    ascending -> R.drawable.board_up
                    else -> R.drawable.board_down
                }
            )
            button.setBackgroundColor(context.themeColor(colorSecondaryContainer))
            button.setTextColor(context.themeColor(colorOnSecondaryContainer))
            if (spoken != null) button.contentDescription = context.getString(spoken)
        }
        ViewCompat.setAccessibilityDelegate(
            button,
            describe {
                setCollectionItemInfo(CollectionItemInfoCompat.obtain(row, 1, 0, 1, false, chosen))
                if (chosen) isSelected = true
            },
        )
        button.setOnClickListener {
            close()
            choose(value, value != NoteOrder.CUSTOM && chosen && !ascending)
        }
    }

    private fun describe(more: AccessibilityNodeInfoCompat.() -> Unit) =
        object : AccessibilityDelegateCompat() {
            override fun onInitializeAccessibilityNodeInfo(
                host: View,
                info: AccessibilityNodeInfoCompat,
            ) {
                super.onInitializeAccessibilityNodeInfo(host, info)
                info.more()
            }
        }
}
