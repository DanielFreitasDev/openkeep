package dev.openkeep.android

import android.animation.LayoutTransition
import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.Parcelable
import android.os.SystemClock
import android.util.AttributeSet
import android.view.InputDevice
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.Menu
import android.view.MenuItem
import android.view.VelocityTracker
import android.view.View
import android.view.ViewGroup
import android.view.ViewPropertyAnimator
import android.view.accessibility.AccessibilityManager
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.RelativeLayout
import android.widget.TextView
import androidx.annotation.ColorInt
import androidx.annotation.DrawableRes
import androidx.annotation.LayoutRes
import androidx.annotation.StringRes
import androidx.appcompat.widget.Toolbar
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ComposeView
import androidx.coordinatorlayout.widget.CoordinatorLayout
import androidx.core.graphics.Insets
import androidx.core.os.BundleCompat
import androidx.core.view.AccessibilityDelegateCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat.AccessibilityActionCompat
import androidx.core.view.children
import androidx.core.view.doOnLayout
import androidx.core.view.doOnNextLayout
import androidx.core.view.get
import androidx.core.view.insets.GradientProtection
import androidx.core.view.insets.ProtectionLayout
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.ItemTouchHelper
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.StaggeredGridLayoutManager
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.google.android.material.R.attr.colorOnSurface
import com.google.android.material.R.attr.colorPrimaryContainer
import com.google.android.material.R.attr.colorSurfaceContainer
import com.google.android.material.appbar.AppBarLayout
import com.google.android.material.appbar.AppBarLayout.LayoutParams.SCROLL_FLAG_ENTER_ALWAYS
import com.google.android.material.appbar.AppBarLayout.LayoutParams.SCROLL_FLAG_NO_SCROLL
import com.google.android.material.appbar.AppBarLayout.LayoutParams.SCROLL_FLAG_SCROLL
import com.google.android.material.appbar.AppBarLayout.LayoutParams.SCROLL_FLAG_SNAP
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.progressindicator.CircularProgressIndicator
import org.json.JSONObject

/** The screens the drawer leads to. [label] says which label [R.string.labels] shows. */
internal data class BoardPlace(@param:StringRes val section: Int, val label: String = "") {
    val home
        get() = section == R.string.notes

    val trash
        get() = section == R.string.trash
}

internal enum class BoardLayout {
    Grid,
    List,
    Compact,
}

/** What the board's views ask the app for. */
internal interface BoardEvents {
    fun open(id: String)

    fun choose(ids: Set<String>)

    /** Saves the order a drag left; false when these notes have none to change yet. */
    fun reorder(before: List<String>, after: List<String>): Boolean

    fun go(place: BoardPlace)

    fun search(on: Boolean)

    fun query(text: String)

    fun filter(key: String)

    fun switchLayout()

    fun sort()

    fun refresh()

    fun retry()

    fun closeBanner()

    fun expand(on: Boolean)

    fun create(kind: String)

    /** Makes a note of what came from another app. */
    fun create(text: String, pictures: List<Uri>)

    fun mutate(action: String, notes: List<JSONObject>)

    fun menu(page: String)

    /**
     * Goes on with the next account on the device, or the one before. [refused] runs if that one is
     * not there any more.
     */
    fun turnAccount(forward: Boolean, refused: () -> Unit)

    fun closeLabels()
}

/** What has brought the board up, for what it is to show then. */
internal enum class Entrance {
    /** Somebody opened the app. */
    Launch,

    /** They come from the accounts, and may have changed to another one there. */
    Accounts,

    /** They changed to another account with a swipe over the disc of the last one. */
    Swipe,
}

/** Everything the board shows at one moment. The views compare it with the moment before. */
internal class BoardPage(
    /** What has just brought the board up, or null for one that comes back. */
    val entrance: Entrance?,
    val account: Account,
    /** How many accounts there are on the device, or 0 while that is not known. */
    val accounts: Int,
    val dark: Boolean,
    val place: BoardPlace,
    val title: String,
    val rows: List<BoardRow>,
    /** All that the search tiles are made of. */
    val notes: List<JSONObject>,
    val book: LabelBook,
    /** The state of "Edit labels" while that screen covers the board. */
    val labelling: Bundle?,
    val chosen: List<JSONObject>,
    val searching: Boolean,
    /** What the search field says. */
    val query: String,
    /** What of that has been looked for. */
    val asked: String,
    val filter: String,
    val hint: String,
    val layout: BoardLayout,
    val order: Int,
    val ascending: Boolean,
    val busy: Boolean,
    /** Whether the notes are still on their way to the board. */
    val loading: Boolean,
    val expanded: Boolean,
    /** The note whose card the editor stands in for. */
    val hidden: String?,
    /** Whether a note or another screen lies over the board. No finger pulls the drawer then. */
    val locked: Boolean,
    /** Whether a note may open in a window next to this one. */
    val windows: Boolean,
    val notices: Notices,
    val events: BoardEvents,
) {
    val tags = book.labels
    val labels = tags.associate { it.id to it.name }
    val selected = chosen.mapTo(HashSet()) { it.id }
    val selecting = chosen.isNotEmpty()
    val compact = layout == BoardLayout.Compact
    val look = CardLook(account, dark, labels, compact, if (searching) asked.trim() else "")
    val creates = !searching && !place.trash && place.section != R.string.archive
    /** Whether the search still waits for a word or a tile. */
    val tiles = searching && asked.isEmpty() && filter.isEmpty()
    val finds = searching && !tiles
    val empty = rows.none { it is BoardRow.Note }
}

/**
 * One screen of the board: a list of notes under its header. Keep builds the same screens out of
 * the same library classes, which is why they also move alike.
 */
internal abstract class BoardPane(
    protected val context: BoardContext,
    parent: ViewGroup,
    @LayoutRes layout: Int,
    first: BoardPage,
    /** How many cards there is room for side by side. */
    private val columns: () -> Int,
) {
    val root = LayoutInflater.from(context).inflate(layout, parent, false) as CoordinatorLayout

    var page by mutableStateOf(first)
        private set

    val events
        get() = page.events

    val selecting
        get() = page.selecting

    /** A swipe that began on a card must not pull the list down. */
    var pullable = true
        set(value) {
            field = value
            updatePull()
        }

    val tracker: VelocityTracker = VelocityTracker.obtain()

    /** The swiped card on its way out. */
    var leaving: ViewPropertyAnimator? = null

    /** Whether a note can be open beside the board. The bars do not stand out from it then. */
    protected val beside = context.resources.getBoolean(R.bool.board_beside_note)
    protected val bar: AppBarLayout = root.findViewById(R.id.board_bar)
    protected val header: ViewGroup = root.findViewById(R.id.board_header)
    protected val selection: MaterialToolbar = root.findViewById(R.id.board_selection)
    protected val search: QueryBar = root.findViewById(R.id.board_query_bar)
    protected val list: RecyclerView = root.findViewById(R.id.board_list)
    private val refresh: SwipeRefreshLayout = root.findViewById(R.id.board_refresh)
    private val tiles: RecyclerView = root.findViewById(R.id.board_tiles)
    private val field: EditText = root.findViewById(R.id.board_query)
    private val clear: View = root.findViewById(R.id.board_query_clear)
    private val empty: View = root.findViewById(R.id.board_empty)
    private val emptyText: TextView = root.findViewById(R.id.board_empty_text)
    private val spinner: LateSpinner = root.findViewById(R.id.board_spinner)
    private val spoken: TextView = root.findViewById(R.id.board_spoken)

    private val adapter = BoardAdapter(this)
    private val offers = BoardTiles(tiles, ::hideKeyboard) { events.filter(it) }
    private val grid = StaggeredGridLayoutManager(1, RecyclerView.VERTICAL)
    private val dragging = ItemTouchHelper(CardDrag(this))
    private val swept = HashMap<String, JSONObject>()
    private var lifted: NoteHolder? = null

    /** The order of the section a card was lifted from, until the new one is saved. */
    private var before: List<String>? = null
    private val save = Runnable { saveOrder() }

    /** Whether the list waits to show the page's rows. */
    private var stale = false

    /** Whether there was no note to show the last time that notes were asked for. */
    private var bare = false

    /** Whether the board has just been on the screen, before a turn of the device. */
    private val returns = !parent.isLaidOut && !first.empty

    /** The row that gets the focus once the list has scrolled to it. */
    private var awaited = RecyclerView.NO_POSITION
    private var atTop = true
    private var renewing = false

    /** Whether a button renews the board, for who has a keyboard or a mouse and not a finger. */
    private val renewable =
        context.resources.getBoolean(R.bool.board_refresh_button) &&
            (context.hasKeyboard || hasMouse())

    init {
        list.setHasFixedSize(true)
        list.layoutManager = grid
        list.adapter = adapter
        list.receiveNotes({ !selecting }, { text, pictures -> events.create(text, pictures) })
        list.itemAnimator = BoardAnimator()
        list.addItemDecoration(BoardSpacing(dimension(R.dimen.board_gap)))
        dragging.attachToRecyclerView(list)
        list.addOnScrollListener(
            object : RecyclerView.OnScrollListener() {
                override fun onScrollStateChanged(list: RecyclerView, state: Int) {
                    if (state == RecyclerView.SCROLL_STATE_DRAGGING) page.notices.leave()
                }

                override fun onScrolled(list: RecyclerView, x: Int, y: Int) {
                    if (awaited < 0) return
                    val holder = list.findViewHolderForAdapterPosition(awaited)
                    holder?.itemView?.requestFocusFromTouch()
                    awaited = RecyclerView.NO_POSITION
                }
            }
        )
        bar.addOnOffsetChangedListener(
            AppBarLayout.OnOffsetChangedListener { _, offset ->
                atTop = offset == 0
                updatePull()
            }
        )
        refresh.setProgressViewOffset(true, context.pixels(40f), context.pixels(144f))
        refresh.setProgressBackgroundColorSchemeColor(context.themeColor(colorPrimaryContainer))
        refresh.setColorSchemeColors(context.themeColor(androidx.appcompat.R.attr.colorPrimary))
        refresh.setOnRefreshListener(::renew)
        root
            .findViewById<ProtectionLayout>(R.id.board_protection)
            .veil(context.themeColor(colorSurfaceContainer))
        emptyText.keepType(14f)
        @SuppressLint("ClickableViewAccessibility")
        empty.setOnTouchListener { _, _ ->
            page.notices.leave()
            false
        }
        prepareSearch()
        prepareSelection()
        val snackbars: ViewGroup = root.findViewById(R.id.board_snackbars)
        page.notices.onBoard {
            snackbars.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                bottomMargin = if (page.creates) context.pixels(120f) else 0
            }
            snackbars
        }
        root.findViewById<ComposeView>(R.id.board_overlay).setContent {
            Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                if (page.creates)
                    CreateMenu(page.expanded, page.events::expand, page.events::create)
            }
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            inset(insets.edges)
            insets
        }
    }

    /** Fills the pane for the first time. Subclasses call it once they are ready. */
    protected fun start() {
        // The notes come once the list has been laid out, which is what makes them fade in. Only
        // after a turn of the device they are there from the start.
        stale = true
        if (returns) fill() else list.doOnLayout { list.post(::showRows) }
        arrange()
        showMenu()
        if (page.searching) {
            field.setText(page.query)
            switchSearch()
            unfold()
        }
        if (page.selecting) {
            showCount()
            showSelection(true)
        }
    }

    open fun show(next: BoardPage) {
        val last = page
        page = next
        if (next.searching != last.searching) switchSearch()
        if (next.searching != last.searching || next.tiles != last.tiles) unfold()
        if (field.text.toString() != next.query) field.setText(next.query)
        if (next.selecting) showCount()
        if (next.selecting != last.selecting) showSelection(next.selecting)
        if (next.selecting && !last.selecting) next.notices.leave()
        if (next.rows !== last.rows) {
            stale = true
            if (next.searching && !next.empty) sayCount()
        }
        if (before == null) showRows()
        // As in Keep the first card has the focus after a search, not the one that had it before.
        if (last.searching && !next.searching && !list.isInTouchMode)
            list.doOnNextLayout { list.requestFocus() }
        cards().forEach(::settle)
        if (next.order != last.order || next.ascending != last.ascending) list.scrollToPosition(0)
        if (renewing && last.busy && !next.busy) {
            renewing = false
            refresh.isRefreshing = false
        }
        arrange()
        showMenu()
        // In Keep each layout is a list of its own, and so is what a search finds: it begins at its
        // top, and all its cards fade in.
        if (next.layout != last.layout || next.finds != last.finds) list.adapter = adapter
    }

    fun card(id: String): BoardCard? = cards().firstOrNull { it.note.id == id }?.card

    private fun cards() =
        list.children.mapNotNull { list.getChildViewHolder(it) as? NoteHolder }.toList()

    private fun showRows() {
        if (stale && list.isLaidOut) fill()
    }

    private fun fill() {
        stale = false
        // A card swiped away comes back into sight with its note's next state, if it stays at all.
        swept.values.retainAll { note -> page.rows.any { it is BoardRow.Note && it.note === note } }
        adapter.show(page.rows)
    }

    /** A screen reader hears how many notes a search found. */
    private fun sayCount() {
        val count = page.rows.count { it is BoardRow.Note }
        say(context.resources.getQuantityString(R.plurals.search_results, count, count))
    }

    /** Follows a board that has become wide or narrow enough for another number of columns. */
    fun regroup() {
        val before = grid.spanCount
        arrange()
        if (grid.spanCount == before) return
        // Rows that are new to the list are what has the cards move to their places.
        stale = true
        showRows()
    }

    private fun arrange() {
        val columns = if (page.layout == BoardLayout.Grid) columns() else 1
        if (grid.spanCount != columns) grid.spanCount = columns
        // The search tiles do not count: under them that is as it was before they came up.
        if (!page.tiles) bare = page.empty
        steer()
        offers.show(page)
        tiles.isVisible = page.tiles
        list.isVisible = !page.tiles
        spinner.waiting = page.loading
        empty.isVisible = page.empty && !page.tiles && !page.loading
        if (empty.isVisible) showEmpty()
        field.hint = page.hint
        // Once it has been there, its place stays free.
        if (page.query.isNotEmpty()) clear.isVisible = true
        else if (clear.isVisible) clear.isInvisible = true
        updatePull()
    }

    /**
     * Keep's header stays put while notes are chosen, there is none to scroll or a screen reader is
     * on. It has to be back before that: the library moves its content along only while the header
     * may scroll, and would leave it out of sight.
     */
    private fun steer() {
        val still = page.selecting || bare || context.exploredByTouch()
        if (still && !atTop) {
            bar.setExpanded(true, false)
            return bar.doOnNextLayout { bar.post(::steer) }
        }
        val flags =
            if (still) SCROLL_FLAG_NO_SCROLL
            else SCROLL_FLAG_SCROLL or SCROLL_FLAG_ENTER_ALWAYS or SCROLL_FLAG_SNAP
        val params = header.layoutParams as AppBarLayout.LayoutParams
        if (params.scrollFlags == flags) return
        params.scrollFlags = flags
        header.requestLayout()
    }

    private fun updatePull() {
        refresh.isEnabled = page.place.home && atTop && pullable && lifted == null
    }

    private fun showEmpty() {
        val (icon, message) =
            when {
                page.searching -> R.drawable.board_search to R.string.no_matching_notes
                page.place.section == R.string.archive ->
                    R.drawable.board_archive to R.string.empty_archive
                page.place.trash -> R.drawable.board_delete to R.string.empty_trash_hint
                page.place.section == R.string.labels ->
                    R.drawable.board_label to R.string.empty_label
                page.place.section == R.string.reminders ->
                    R.drawable.board_notifications to R.string.empty_reminders
                else -> R.drawable.board_lightbulb to R.string.empty
            }
        val words = context.getString(message)
        if (emptyText.text.toString() != words) emptyText.tellEmpty(icon, words, page.dark)
    }

    protected open fun inset(insets: Insets) {
        val edge = dimension(R.dimen.board_edge)
        list.updatePadding(
            left = edge + insets.left,
            right = edge + insets.right,
            bottom = context.pixels(120f) + insets.bottom,
        )
        empty.updatePadding(left = insets.left, right = insets.right, bottom = insets.bottom)
        // Keep does not mirror the room beside these.
        tiles.updatePadding(
            left = dimension(R.dimen.board_tiles_left) + insets.left,
            right = dimension(R.dimen.board_tiles_right) + insets.right,
            bottom = context.pixels(24f) + insets.bottom,
        )
    }

    protected fun dimension(id: Int) = context.resources.getDimensionPixelSize(id)

    // The search field.

    private fun prepareSearch() {
        field.keepType(16f, contextual = false)
        field.doAfterTextChanged {
            val text = it.toString()
            if (text != page.query) events.query(text)
        }
        field.setOnEditorActionListener { _, _, _ ->
            leaveField()
            true
        }
        clear.setOnClickListener { field.setText("") }
        root.findViewById<View>(R.id.board_query_back).setOnClickListener { events.search(false) }
    }

    private fun switchSearch() {
        if (page.searching) offers.fold() else leaveField()
        search.whenShown = if (page.searching) ::writeQuery else null
        showSearch(page.searching)
    }

    /** Swaps the header for the search field or back. */
    protected abstract fun showSearch(on: Boolean)

    /** Brings the header back into sight, as Keep does when a search begins, finds or ends. */
    private fun unfold() {
        bar.setExpanded(true, true)
        if (page.tiles || !page.searching) steady(page.tiles)
    }

    /** Keeps the header from changing its color when notes scroll under it, or lets it again. */
    protected abstract fun steady(on: Boolean)

    fun writeQuery() {
        field.setSelection(field.length())
        if (field.hasWindowFocus()) return Typing.start(field)
        // The keyboard only comes to a window with the focus, which after a turn takes a moment.
        field.requestFocus()
        field.onWindowFocus { if (page.searching) Typing.start(field) }
    }

    /**
     * Puts the keyboard away. Whoever types on a real one goes on with the first card, as in Keep,
     * where the same Enter opens it: that card hears the key come up.
     */
    fun leaveField() {
        hideKeyboard()
        if (field.hasFocus() && (field.isInTouchMode || !list.requestFocus())) field.clearFocus()
    }

    /** The field stays focused: its caret goes on blinking, as Keep's does over the tiles. */
    private fun hideKeyboard() {
        keyboard().hideSoftInputFromWindow(root.windowToken, 0)
    }

    private fun keyboard() = context.getSystemService(InputMethodManager::class.java)

    // The selection.

    private fun prepareSelection() {
        selection.setNavigationOnClickListener { events.choose(emptySet()) }
        selection.inflateMenu(R.menu.board_selection)
        selection.setOnMenuItemClickListener(::act)
    }

    /** Swaps the header for the selection bar or back. */
    protected abstract fun showSelection(on: Boolean)

    private fun showCount() {
        selection.write(page.chosen.size.toString(), 22f)
        val trash = page.place.trash
        val one = page.chosen.size == 1
        val pinned = page.chosen.all { it.optBoolean("pinned") }
        val archived = page.chosen.all { it.optBoolean("archived") }
        val menu = selection.menu
        fun set(id: Int, visible: Boolean, block: MenuItem.() -> Unit = {}) =
            menu.findItem(id).run {
                if (isVisible != visible) isVisible = visible
                block()
            }
        set(R.id.board_pin, !trash && !pinned)
        set(R.id.board_unpin, !trash && pinned)
        set(R.id.board_reminder, !trash) {
            isEnabled = one
            icon?.mutate()?.alpha = if (one) 255 else 153
        }
        set(R.id.board_color, !trash)
        set(R.id.board_labels, !trash) {
            val none = page.chosen.all { it.ids().isEmpty() }
            setTitle(if (none) R.string.board_add_label else R.string.board_change_labels)
        }
        set(R.id.board_archive, !trash && !archived)
        set(R.id.board_unarchive, !trash && archived)
        set(R.id.board_restore, trash)
        set(R.id.board_accept, !trash && page.chosen.any { !it.isNull("pendingShareAt") })
        set(R.id.board_delete, true) { setTitle(if (trash) R.string.purge else R.string.delete) }
        set(R.id.board_copy, !trash && one)
        set(R.id.board_window, page.windows && !trash && one)
        set(R.id.board_send, !trash && one)
        set(R.id.board_docs, !trash)
    }

    private fun act(item: MenuItem): Boolean {
        when (item.itemId) {
            R.id.board_pin,
            R.id.board_unpin -> mutate("pin")
            R.id.board_archive,
            R.id.board_unarchive -> mutate("archive")
            R.id.board_restore -> mutate("restore")
            R.id.board_accept -> mutate("accept")
            R.id.board_reminder -> events.menu("remind")
            R.id.board_color -> events.menu("color")
            R.id.board_labels -> events.menu("labels")
            R.id.board_delete -> events.menu(if (page.place.trash) "purge" else "confirmTrash")
            R.id.board_copy -> events.menu("copy")
            R.id.board_window -> events.menu("window")
            R.id.board_send -> events.menu("send")
            R.id.board_docs -> events.menu("docs")
            else -> return false
        }
        return true
    }

    private fun mutate(action: String) = events.mutate(action, page.chosen)

    /** Syncs, with the spinner on screen until that is done. */
    protected fun renew() {
        renewing = true
        refresh.isRefreshing = true
        events.refresh()
        showMenu()
        // The sync may have ended before the board could hear of it.
        refresh.postDelayed(
            {
                if (!page.busy) refresh.isRefreshing = false
                showMenu()
            },
            1000,
        )
    }

    /** Brings the screen's own menu up to date. */
    protected abstract fun showMenu()

    protected fun Menu.offerRefresh(offered: Boolean) {
        findItem(R.id.board_renew).isVisible = offered && renewable && !refresh.isRefreshing
    }

    /** Shows the button that leads to the other layout. */
    protected fun Menu.offerLayout(offered: Boolean) {
        val grid = page.layout == BoardLayout.Grid
        findItem(R.id.board_to_list).isVisible = offered && grid
        findItem(R.id.board_to_grid).isVisible = offered && !grid
    }

    // The cards. BoardGestures.kt calls most of these.

    fun listen(holder: NoteHolder) {
        val card = holder.card
        card.setOnTouchListener(CardSwipe(this, holder))
        card.setOnClickListener {
            if (holder.settling) return@setOnClickListener
            if (selecting) return@setOnClickListener toggle(holder)
            leaveField()
            events.open(holder.note.id)
        }
        card.setOnLongClickListener {
            if (holder.settling) return@setOnLongClickListener false
            leaveField()
            val drags = draggable() && adapter.itemCount > 1
            toggle(holder)
            if (drags) dragging.startDrag(holder)
            true
        }
        card.setOnKeyListener { _, key, event ->
            val opens = key == KeyEvent.KEYCODE_ENTER && !selecting && !event.isShiftPressed
            if (key != KeyEvent.KEYCODE_X && key != KeyEvent.KEYCODE_ENTER)
                return@setOnKeyListener false
            if (event.action == KeyEvent.ACTION_UP)
                if (opens) events.open(holder.note.id) else toggle(holder)
            true
        }
        ViewCompat.setAccessibilityDelegate(
            card,
            object : AccessibilityDelegateCompat() {
                override fun onInitializeAccessibilityNodeInfo(
                    host: View,
                    info: AccessibilityNodeInfoCompat,
                ) {
                    super.onInitializeAccessibilityNodeInfo(host, info)
                    val label =
                        when {
                            selecting -> R.string.card_toggle
                            draggable() -> R.string.card_select_or_drag
                            else -> R.string.card_select
                        }
                    info.addAction(
                        AccessibilityActionCompat(
                            AccessibilityNodeInfoCompat.ACTION_LONG_CLICK,
                            context.getString(label),
                        )
                    )
                }
            },
        )
    }

    private fun draggable() =
        page.place.home && page.order == NoteOrder.CUSTOM && !page.searching && !selecting

    private fun toggle(holder: NoteHolder) {
        val id = holder.note.id
        events.choose(if (id in page.selected) page.selected - id else page.selected + id)
    }

    // The focus, which the arrow keys and the shortcuts of a keyboard move.

    private val focusedAt
        get() = list.focusedChild?.let(list::getChildAdapterPosition) ?: RecyclerView.NO_POSITION

    /** The note whose card has the focus. */
    val focused: JSONObject?
        get() = (adapter.rows.getOrNull(focusedAt) as? BoardRow.Note)?.note

    /** Where the note [back] from or after the row [at] is, or -1. */
    private fun beside(at: Int, back: Boolean): Int {
        val rows = adapter.rows
        val way = if (back) (at - 1 downTo 0) else (at + 1..rows.lastIndex)
        return way.firstOrNull { rows[it] is BoardRow.Note } ?: RecyclerView.NO_POSITION
    }

    /** Focuses the next note, or the one before. Without a focus yet, the first or the last. */
    fun step(back: Boolean): Boolean {
        val at = focusedAt
        val fresh = at == RecyclerView.NO_POSITION
        val to = beside(if (fresh && back) adapter.itemCount else at, back)
        if (to == RecyclerView.NO_POSITION) {
            if (!fresh) say(if (back) R.string.focus_first else R.string.focus_last)
            return false
        }
        val there = list.findViewHolderForAdapterPosition(to)
        if (there?.itemView?.requestFocusFromTouch() == true) return true
        awaited = to
        list.smoothScrollToPosition(to)
        return true
    }

    /** Swaps the note that has the focus with the next one, or with the one before. */
    fun shift(back: Boolean): Boolean {
        val note = focused ?: return false
        val section = adapter.rows.sectionAt(focusedAt)
        val at = section.indexOf(note.id)
        val to = if (back) at - 1 else at + 1
        if (to !in section.indices) {
            say(if (back) R.string.move_first else R.string.move_last)
            return false
        }
        val swapped = section.toMutableList().apply { add(to, removeAt(at)) }
        if (!events.reorder(section, swapped)) return false
        list.smoothScrollToPosition(beside(focusedAt, back))
        say(if (back) R.string.moved_up else R.string.moved_down)
        return true
    }

    private fun say(@StringRes words: Int) = say(context.getString(words))

    /** Lets a screen reader say something. */
    private fun say(words: String) {
        spoken.text = ""
        spoken.text = words
    }

    /** Makes a card look the way the board stands: chosen or not, there or away. */
    fun settle(holder: NoteHolder) {
        val id = holder.note.id
        if (holder !== lifted) holder.choose(id in page.selected)
        holder.card.absent = id == page.hidden
        holder.card.isInvisible = id in swept
    }

    /** Whether swiping [note] away archives it. */
    fun archives(note: JSONObject) =
        !note.optBoolean("archived") &&
            !page.searching &&
            (page.place.home || page.place.section == R.string.labels)

    /** [note]'s card left the screen. Its place stays empty until the note leaves too. */
    fun swept(note: JSONObject) {
        swept[note.id] = note
        cards().forEach(::settle)
        pullable = true
        events.mutate("archive", listOf(note))
    }

    fun lift(holder: NoteHolder) {
        if (before != null) {
            list.removeCallbacks(save)
            saveOrder()
        }
        lifted = holder
        before = adapter.rows.sectionAt(holder.bindingAdapterPosition)
        holder.choose(true)
        holder.card.cardElevation = context.pixels(8f).toFloat()
        updatePull()
    }

    fun move(holder: NoteHolder, target: NoteHolder): Boolean {
        val from = holder.bindingAdapterPosition
        val to = target.bindingAdapterPosition
        if (from < 0 || to < 0) return false
        val span = minOf(from, to)..maxOf(from, to)
        if (span.any { adapter.rows[it] !is BoardRow.Note }) return false
        if (selecting) events.choose(emptySet())
        holder.card.isPressed = true
        holder.card.cardElevation = context.pixels(8f).toFloat()
        adapter.rows.add(to, adapter.rows.removeAt(from))
        adapter.notifyItemMoved(from, to)
        return true
    }

    fun drop(holder: NoteHolder) {
        lifted = null
        // A card that was held but went nowhere keeps its shadow for as long as it is chosen. The
        // tint of a raised card only comes with the card's own elevation, which stays down.
        if (selecting) holder.card.elevation = context.pixels(8f).toFloat()
        else holder.choose(false)
        updatePull()
        // Keep saves the new order half a second later. Until then nothing may shuffle the list.
        list.postDelayed(save, 500)
    }

    private fun saveOrder() {
        val old = before ?: return
        before = null
        val at = adapter.rows.indexOfFirst { it.key == old.first() }
        val new = if (at < 0) old else adapter.rows.sectionAt(at)
        if (new != old && !events.reorder(old, new)) stale = true
        showRows()
    }
}

private fun hasMouse() =
    InputDevice.getDeviceIds().any {
        InputDevice.getDevice(it)?.supportsSource(InputDevice.SOURCE_MOUSE) == true
    }

/** A spinner for waits of more than a second. Once it shows it stays for a moment at least. */
internal class LateSpinner(context: Context, attrs: AttributeSet?) : FrameLayout(context, attrs) {
    private val spinner = CircularProgressIndicator(context)
    private var since = 0L
    private val enter = Runnable {
        since = SystemClock.uptimeMillis()
        alpha = 1f
        spinner.isVisible = true
    }
    private val leave = Runnable {
        animate().alpha(0f).setDuration(500).withEndAction { spinner.isVisible = false }
    }

    var waiting = false
        set(value) {
            if (field == value) return
            field = value
            removeCallbacks(if (value) leave else enter)
            if (value) postDelayed(enter, 1000)
            else if (spinner.isVisible) postDelayed(leave, since + 600 - SystemClock.uptimeMillis())
        }

    init {
        spinner.isIndeterminate = true
        spinner.isVisible = false
        addView(spinner)
    }
}

/**
 * The search field and its buttons. As in Keep the keyboard comes up as soon as they show, but
 * after a turn of the device only if the field has had the focus until then.
 */
internal class QueryBar(context: Context, attrs: AttributeSet?) : RelativeLayout(context, attrs) {
    var whenShown: (() -> Unit)? = null

    override fun onFinishInflate() {
        super.onFinishInflate()
        layoutTransition.enableTransitionType(LayoutTransition.CHANGING)
    }

    override fun onVisibilityChanged(view: View, visibility: Int) {
        super.onVisibilityChanged(view, visibility)
        if (view !== this || visibility != VISIBLE) return
        whenShown?.invoke()
        whenShown = null
    }

    override fun onSaveInstanceState(): Parcelable {
        val state = super.onSaveInstanceState()
        return Bundle().apply {
            putParcelable(STATE, state)
            putBoolean(FOCUSED, findViewById<View>(R.id.board_query).hasFocus())
        }
    }

    override fun onRestoreInstanceState(state: Parcelable?) {
        val saved = state as Bundle
        super.onRestoreInstanceState(
            BundleCompat.getParcelable(saved, STATE, Parcelable::class.java)
        )
        if (!saved.getBoolean(FOCUSED)) whenShown = null
    }

    /**
     * Holds the size the bar has two frames from now, for as long as the search bar would fold it
     * up. Keep's list gets its notes back at that moment, and the layout this causes sets off the
     * transition above, which overrules the folding: the field just fades where it is.
     */
    fun hold() = postOnAnimation { postOnAnimation(::requestLayout) }

    private companion object {
        const val STATE = "state"
        const val FOCUSED = "focused"
    }
}

/**
 * Lets the list reach up under the floating search bar. The library's own behavior for that also
 * strips the header of its color and elevation, which Keep's never loses.
 */
internal class UnderSearchBar(context: Context, attrs: AttributeSet?) :
    AppBarLayout.ScrollingViewBehavior(context, attrs) {
    override fun shouldHeaderOverlapScrollingChild() = true
}

/** Says that there is nothing to show, under a large picture of what there could be. */
internal fun TextView.tellEmpty(@DrawableRes icon: Int, words: String, dark: Boolean) {
    val size = context.pixels(120f)
    val image = checkNotNull(context.getDrawable(icon)).mutate()
    image.setTint(if (dark) 0xffe8eaed.toInt() else 0xfffbbc04.toInt())
    image.setBounds(0, 0, size, size)
    setCompoundDrawables(null, image, null, null)
    text = words
}

/** Lets [color] fade in towards the top, so the status bar stays readable over the list. */
internal fun ProtectionLayout.veil(@ColorInt color: Int) =
    setProtections(listOf(GradientProtection(WindowInsetsCompat.Side.TOP, color)))

/** Sets the title in the app's own type. The toolbar makes the view when it first needs it. */
internal fun Toolbar.write(title: String, size: Float) {
    this.title = title
    children
        .filterIsInstance<TextView>()
        .firstOrNull { it.text.toString() == title }
        ?.apply {
            keepType(size, display = true)
            setTextColor(context.themeColor(colorOnSurface))
        }
}

internal fun Context.exploredByTouch() =
    getSystemService(AccessibilityManager::class.java).isTouchExplorationEnabled

/** What covers the edges of the window: the system's bars, the camera and the keyboard. */
internal val WindowInsetsCompat.edges: Insets
    get() =
        getInsets(
            WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or
                WindowInsetsCompat.Type.ime()
        )
