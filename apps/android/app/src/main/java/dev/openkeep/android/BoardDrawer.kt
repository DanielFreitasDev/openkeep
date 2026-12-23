package dev.openkeep.android

import android.content.Intent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.ImageView
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.annotation.LayoutRes
import androidx.annotation.StringRes
import androidx.core.net.toUri
import androidx.core.view.AccessibilityDelegateCompat
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import androidx.core.widget.TextViewCompat
import com.google.android.material.R.attr.colorOnPrimaryContainer
import com.google.android.material.R.attr.colorOnSurface
import org.json.JSONObject

/**
 * The rows of the drawer, for a list like Keep's: the screens and the labels, then the pages the
 * app is set up on. OpenKeep's own come last, under a heading.
 */
internal class DrawerRows(
    private val look: BoardContext,
    private val go: (BoardPlace) -> Unit,
    private val menu: (String) -> Unit,
    private val sync: () -> Unit,
    private val leave: (Intent) -> Unit,
) : BaseAdapter() {
    private enum class Kind(@param:LayoutRes val layout: Int) {
        NAME(R.layout.drawer_name),
        ROW(R.layout.drawer_row),
        RULE(R.layout.drawer_rule),
        LABELS(R.layout.drawer_labels),
        CREATE(R.layout.drawer_create),
        EXTRAS(R.layout.drawer_extras),
    }

    private class Row(
        val kind: Kind,
        val name: String = "",
        @param:DrawableRes val icon: Int = 0,
        val place: BoardPlace? = null,
        val act: (() -> Unit)? = null,
    )

    private var rows = emptyList<Row>()
    private var place: BoardPlace? = null

    /** Lists the [labels] among the screens and marks the row of the [place] on show. */
    fun show(labels: List<JSONObject>, place: BoardPlace) {
        this.place = place
        rows = buildList {
            add(Row(Kind.NAME))
            add(screen(R.string.notes, R.drawable.board_lightbulb))
            add(screen(R.string.reminders, R.drawable.board_notifications))
            if (labels.isNotEmpty()) {
                add(Row(Kind.RULE))
                add(Row(Kind.LABELS))
                for (label in labels) {
                    val to = BoardPlace(R.string.labels, label.id)
                    add(Row(Kind.ROW, label.name, R.drawable.board_label, to) { go(to) })
                }
            }
            add(Row(Kind.CREATE) { menu("newLabel") })
            if (labels.isNotEmpty()) add(Row(Kind.RULE))
            add(screen(R.string.archive, R.drawable.board_archive))
            add(screen(R.string.trash, R.drawable.board_delete))
            add(link(R.string.settings, R.drawable.board_settings) { menu("settings") })
            add(
                link(R.string.help_feedback, R.drawable.board_help) {
                    leave(Intent(Intent.ACTION_VIEW, look.getString(R.string.help_url).toUri()))
                }
            )
            add(Row(Kind.RULE))
            add(Row(Kind.EXTRAS))
            add(screen(R.string.templates, R.drawable.board_templates))
            add(link(R.string.sync, R.drawable.board_refresh, sync))
        }
        notifyDataSetChanged()
    }

    private fun screen(@StringRes name: Int, @DrawableRes icon: Int): Row {
        val to = BoardPlace(name)
        return Row(Kind.ROW, look.getString(name), icon, to) { go(to) }
    }

    private fun link(@StringRes name: Int, @DrawableRes icon: Int, act: () -> Unit) =
        Row(Kind.ROW, look.getString(name), icon, act = act)

    override fun getView(position: Int, old: View?, parent: ViewGroup): View {
        val row = rows[position]
        val view = old ?: LayoutInflater.from(look).inflate(row.kind.layout, parent, false)
        when (row.kind) {
            Kind.NAME ->
                view.findViewById<TextView>(R.id.drawer_name).apply {
                    wearName(look)
                    TextViewCompat.setFirstBaselineToTopHeight(this, look.pixels(39.2f))
                }
            Kind.ROW -> bind(view, row)
            Kind.LABELS ->
                view.findViewById<View>(R.id.drawer_edit).setOnClickListener { menu("editLabels") }
            Kind.EXTRAS -> ViewCompat.setAccessibilityHeading(view, true)
            Kind.RULE,
            Kind.CREATE -> {}
        }
        if (row.act != null) view.setOnClickListener { row.act() }
        return view
    }

    private fun bind(view: View, row: Row) {
        val active = row.place != null && row.place == place
        val ink = look.themeColor(if (active) colorOnPrimaryContainer else colorOnSurface)
        view.isActivated = active
        view.findViewById<ImageView>(R.id.drawer_icon).apply {
            setImageResource(row.icon)
            setColorFilter(ink)
        }
        view.findViewById<TextView>(R.id.drawer_text).apply {
            text = row.name
            setTextColor(ink)
        }
        // The list marks a row as selected for the arrow keys; to the ear it is the one on show.
        ViewCompat.setAccessibilityDelegate(
            view,
            object : AccessibilityDelegateCompat() {
                override fun onInitializeAccessibilityNodeInfo(
                    host: View,
                    info: AccessibilityNodeInfoCompat,
                ) {
                    super.onInitializeAccessibilityNodeInfo(host, info)
                    info.isSelected = active
                }
            },
        )
    }

    override fun getCount() = rows.size

    override fun getItem(position: Int): Any = rows[position]

    override fun getItemId(position: Int) = position.toLong()

    override fun getItemViewType(position: Int) = rows[position].kind.ordinal

    override fun getViewTypeCount() = Kind.entries.size

    override fun areAllItemsEnabled() = false

    override fun isEnabled(position: Int) = rows[position].act != null
}
