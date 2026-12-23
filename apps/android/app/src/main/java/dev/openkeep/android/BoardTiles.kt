package dev.openkeep.android

import android.annotation.SuppressLint
import android.os.Build
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.annotation.DrawableRes
import androidx.annotation.LayoutRes
import androidx.annotation.StringRes
import androidx.core.view.isVisible
import androidx.recyclerview.widget.RecyclerView
import com.google.android.flexbox.AlignItems
import com.google.android.flexbox.FlexDirection
import com.google.android.flexbox.FlexWrap
import com.google.android.flexbox.FlexboxLayoutManager
import com.google.android.flexbox.JustifyContent
import com.google.android.material.R.attr.colorSurfaceContainer
import com.google.android.material.button.MaterialButton
import java.util.concurrent.Executors
import org.json.JSONObject

/** One thing a search can be narrowed to. [key] is the filter it stands for. */
internal class SearchTile(
    val key: String,
    val name: String,
    @param:DrawableRes val icon: Int = 0,
    @param:ColorInt val color: Int? = null,
)

/** A headed group of tiles. Only its first row shows until it is [open]. */
private class TileGroup(@param:StringRes val title: Int, var open: Boolean = false) {
    var tiles = emptyList<SearchTile>()
}

/** What stands at one position of the list: a heading, a tile or, without either, a gap. */
private class TilePlace(
    val group: TileGroup,
    val tile: SearchTile? = null,
    val head: Boolean = false,
)

/**
 * What the search offers while nothing is typed: tiles for all that the notes hold. Keep lays them
 * out with the same classes, and like there gaps fill up the last row of a group, so that its tiles
 * keep to the columns of the others.
 */
internal class BoardTiles(
    private val list: RecyclerView,
    private val hideKeyboard: () -> Unit,
    private val pick: (String) -> Unit,
) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
    private val context = list.context as BoardContext
    private val grid = FlexboxLayoutManager(context, FlexDirection.ROW)
    private val groups =
        listOf(
            TileGroup(R.string.types),
            TileGroup(R.string.labels),
            TileGroup(R.string.things),
            TileGroup(R.string.people),
            TileGroup(R.string.colors, open = true),
        )
    private var places = emptyList<TilePlace>()

    /** How many tiles fit in the rows that [places] was made for. */
    private var columns = 0
    private var shown: List<Any> = emptyList()

    init {
        grid.flexWrap = FlexWrap.WRAP
        grid.justifyContent = JustifyContent.SPACE_BETWEEN
        grid.alignItems = AlignItems.FLEX_START
        list.setHasFixedSize(true)
        list.layoutManager = grid
        list.adapter = this
        @SuppressLint("ClickableViewAccessibility")
        list.setOnTouchListener { _, event ->
            if (event.action == MotionEvent.ACTION_UP) hideKeyboard()
            false
        }
    }

    /** Brings the tiles up to date. Reading every note takes a while, so another thread does it. */
    fun show(page: BoardPage) {
        val templates = page.place.section == R.string.templates
        val source = listOf(page.notes, page.tags, templates)
        if (source.indices.all { source[it] === shown.getOrNull(it) }) return
        shown = source
        reader.execute {
            val notes = page.notes.filter { it.isNull("trashedAt") && it.template() == templates }
            val tiles = context.searchTiles(notes, page.tags, page.account)
            list.post {
                if (shown !== source) return@post
                groups.zip(tiles) { group, content -> group.tiles = content }
                columns = 0
                @SuppressLint("NotifyDataSetChanged") notifyDataSetChanged()
            }
        }
    }

    /** Every search starts with one row a group, whatever the last one left open. */
    fun fold() {
        groups.forEach { it.open = it.title == R.string.colors }
        columns = 0
        @SuppressLint("NotifyDataSetChanged") notifyDataSetChanged()
    }

    private fun arrange() {
        val room = grid.width - list.paddingStart - list.paddingEnd
        val fitting = room / context.resources.getDimensionPixelSize(R.dimen.board_tile)
        if (fitting == columns) return
        columns = fitting
        places = groups.flatMap { places(it) }
    }

    private fun places(group: TileGroup, open: Boolean = group.open): List<TilePlace> {
        if (group.tiles.isEmpty() || columns <= 0) return emptyList()
        val tiles = if (open) group.tiles else group.tiles.take(columns)
        val gaps = (columns - tiles.size % columns) % columns
        return listOf(TilePlace(group, head = true)) +
            tiles.map { TilePlace(group, it) } +
            List(gaps) { TilePlace(group) }
    }

    override fun getItemCount(): Int {
        arrange()
        return places.size
    }

    override fun getItemViewType(position: Int): Int {
        val place = places[position]
        return when {
            place.head -> R.layout.board_tile_title
            place.tile == null -> R.layout.board_tile_gap
            place.tile.color != null -> R.layout.board_tile_color
            else -> R.layout.board_tile
        }
    }

    override fun onCreateViewHolder(
        parent: ViewGroup,
        @LayoutRes type: Int,
    ): RecyclerView.ViewHolder {
        val view = LayoutInflater.from(context).inflate(type, parent, false)
        when (type) {
            R.layout.board_tile_title -> {
                view.title.keepType(14f, 500)
                view.more.keepType(14f, 500)
            }
            R.layout.board_tile -> {
                view.name.keepType(12f, 500, tracking = CAPTION_TRACKING)
                view.button.keepType(22f)
            }
        }
        return object : RecyclerView.ViewHolder(view) {}
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        val place = places[position]
        val view = holder.itemView
        if (place.head) return bindTitle(holder, place.group)
        val tile = place.tile ?: return
        val button = view.button
        button.contentDescription = tile.name
        button.setOnClickListener {
            hideKeyboard()
            pick(tile.key)
        }
        if (tile.icon == 0) button.icon = null else button.setIconResource(tile.icon)
        if (tile.color != null) {
            button.setBackgroundColor(tile.color)
            return
        }
        view.name.text = tile.name
        button.text = if (tile.icon == 0) tile.name.take(1).uppercase() else null
    }

    private fun bindTitle(holder: RecyclerView.ViewHolder, group: TileGroup) {
        val view = holder.itemView
        view.title.setText(group.title)
        view.more.isVisible = group.tiles.size > columns && group.title != R.string.colors
        view.more.write(group.open)
        view.more.setOnClickListener {
            hideKeyboard()
            group.open = !group.open
            view.more.write(group.open)
            val few = places(group, open = false).size
            val more = places(group, open = true).size - few
            places = groups.flatMap { places(it) }
            if (more == 0) return@setOnClickListener
            val from = holder.bindingAdapterPosition + few
            if (group.open) notifyItemRangeInserted(from, more)
            else notifyItemRangeRemoved(from, more)
        }
    }

    private fun TextView.write(open: Boolean) {
        setText(if (open) R.string.search_less else R.string.search_more)
        if (Build.VERSION.SDK_INT >= 30)
            stateDescription =
                context.getString(if (open) R.string.search_expanded else R.string.search_collapsed)
    }

    private val View.title: TextView
        get() = findViewById(R.id.board_tile_title)

    private val View.more: TextView
        get() = findViewById(R.id.board_tile_more)

    private val View.name: TextView
        get() = findViewById(R.id.board_tile_name)

    private val View.button: MaterialButton
        get() = findViewById(R.id.board_tile_button)

    private companion object {
        val reader = Executors.newSingleThreadExecutor()
    }
}

/** The tiles for [notes]: what they are, their labels, Things and people, and their colors. */
private fun BoardContext.searchTiles(
    notes: List<JSONObject>,
    labels: List<JSONObject>,
    account: Account,
): List<List<SearchTile>> {
    val used = notes.flatMapTo(HashSet()) { it.ids() }
    val things = notes.flatMapTo(HashSet()) { it.things() }
    val names = resources.getStringArray(R.array.color_names)
    val tints = notes.mapTo(HashSet()) { it.optString("color") }
    return listOf(
        noteTypes
            .filter { (key, _) -> notes.any { it.hasFilter(key) } }
            .map { (key, type) -> SearchTile(key, getString(type.name), type.icon) },
        labels
            .filter { it.id in used }
            .map { SearchTile("label:" + it.id, it.optString("name"), R.drawable.board_label) },
        thingTypes
            .filter { (key, _) -> key in things }
            .map { (key, type) -> SearchTile("thing:$key", getString(type.name), type.icon) },
        notes
            .flatMap { it.rows("collaborators") }
            .filter { it.optString("email").isNotBlank() && it.optString("email") != account.email }
            .distinctBy { it.optString("email") }
            .map { person ->
                SearchTile("person:" + person.optString("email"), person.firstName())
            },
        colors
            .withIndex()
            .filter { it.value in tints }
            .map { (index, color) ->
                SearchTile(
                    "color:$color",
                    getString(R.string.color_swatch, names[index]),
                    if (index == 0) R.drawable.board_no_color else 0,
                    noteTint(obj("color" to color), dark) ?: themeColor(colorSurfaceContainer),
                )
            },
    )
}
