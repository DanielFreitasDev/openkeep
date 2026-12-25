package dev.openkeep.android

import android.animation.Animator
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Parcelable
import android.util.AttributeSet
import android.util.TypedValue
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowInsets
import android.view.animation.AnimationUtils
import android.widget.FrameLayout
import android.widget.ListView
import android.widget.TextView
import androidx.appcompat.widget.AppCompatTextView
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.animation.doOnEnd
import androidx.core.content.edit
import androidx.core.graphics.Insets
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.children
import androidx.core.view.doOnLayout
import androidx.core.view.doOnPreDraw
import androidx.core.view.insets.ProtectionLayout
import androidx.core.view.isInvisible
import androidx.core.view.isNotEmpty
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.view.updatePaddingRelative
import androidx.drawerlayout.widget.DrawerLayout
import com.google.android.material.R.attr.colorSurface
import com.google.android.material.R.attr.colorSurfaceBright
import com.google.android.material.R.attr.colorSurfaceContainer
import com.google.android.material.R.attr.colorSurfaceContainerHighest
import com.google.android.material.animation.AnimatableView
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.navigation.NavigationView
import com.google.android.material.search.SearchBar
import com.google.android.material.shape.MaterialShapeDrawable
import java.util.concurrent.TimeUnit

/**
 * The board under its navigation drawer. Every section gets a pane of its own, and the panes change
 * the way Keep's screens do: once the drawer is shut, with a short slide for some of them. The open
 * note comes over them or has a pane beside them, as the [stage] has it.
 */
@SuppressLint("ViewConstructor")
internal class BoardView(
    private val look: BoardContext,
    first: BoardPage,
    private val stage: NoteStage = CoverStage(look),
) : DrawerLayout(look) {
    private var page = first

    /** The section chosen in the drawer, shown as soon as the drawer is shut. */
    private var next: BoardPlace? = null

    var drawerOpen by mutableStateOf(false)
        private set

    private val content = FrameLayout(look)
    private val panes = FrameLayout(look)
    private val beside = (stage as? PaneStage)?.let { TwoPanes(look, panes, it) }
    private val drawer =
        LayoutInflater.from(look).inflate(R.layout.board_drawer, this, false) as NavigationView
    private val rows = DrawerRows(look, ::head, ::turn, ::sync, ::help, ::listShortcuts)
    private var pane: BoardPane
    private var editor: LabelEditor? = null
    private var cover: Cover? = null

    init {
        id = R.id.board
        addView(content, LayoutParams(MATCH_PARENT, MATCH_PARENT))
        stage.screen = this
        stage.board = panes
        when (stage) {
            is PaneStage -> stage.over = content
            is CoverStage -> stage.card = ::card
        }
        content.addView(beside ?: panes)
        if (beside == null) content.addView(stage)
        addView(drawer)
        pane = build()
        panes.addView(pane.root)
        beside?.regroup = { pane.regroup() }
        beside?.let { first.notices.beside = it.snackbars }
        stage.reach()
        showEditor(slides = false)
        fillDrawer()
        lock()
        // The window looks for who gets the focus before there is a board. As in Keep that is the
        // search bar, unless the app is used by touch.
        doOnLayout { if (!isInTouchMode && rootView.findFocus() == null) restoreDefaultFocus() }
        addDrawerListener(
            object : SimpleDrawerListener() {
                // Once the drawer moves, nothing is chosen any more.
                override fun onDrawerStateChanged(state: Int) {
                    if (page.selecting) page.events.choose(emptySet())
                }

                override fun onDrawerOpened(view: View) {
                    drawerOpen = true
                    Typing.stop(view)
                    view.findViewById<View>(R.id.board_drawer_rows).requestFocus()
                }

                override fun onDrawerClosed(view: View) {
                    drawerOpen = false
                    val place = next ?: return
                    next = null
                    page.events.go(place)
                }
            }
        )
    }

    private fun lock() =
        setDrawerLockMode(if (page.locked) LOCK_MODE_LOCKED_CLOSED else LOCK_MODE_UNLOCKED)

    /** As in Keep, a drawer that was open before the device was turned is not beside a note. */
    override fun onRestoreInstanceState(state: Parcelable?) {
        super.onRestoreInstanceState(state)
        if (beside != null) shut()
        // The library tells nobody of a drawer that is open from the start, but Back has to know.
        drawerOpen = isDrawerOpen(drawer)
    }

    private fun fillDrawer() {
        // Raised as it is, the sheet is a shade darker than its list. That shows beside the camera.
        drawer.background = MaterialShapeDrawable.createWithElevationOverlay(look, drawer.elevation)
        drawer
            .findViewById<ProtectionLayout>(R.id.board_drawer_protection)
            .veil(look.themeColor(colorSurface))
        val list: ListView = drawer.findViewById(R.id.board_drawer_rows)
        rows.show(page.tags, page.place)
        list.adapter = rows
        // The arrow keys and Enter get here; a tap goes to the row itself.
        list.setOnItemClickListener { _, row, _, _ -> row.callOnClick() }
        val gap = list.paddingBottom
        // The library's view keeps the insets to itself; the list and the veil need them.
        ViewCompat.setOnApplyWindowInsetsListener(drawer) { _, insets ->
            val edges = insets.edges
            val mirrored = drawer.layoutDirection == LAYOUT_DIRECTION_RTL
            val start = if (mirrored) edges.right else edges.left
            drawer.updatePaddingRelative(start = start)
            list.updatePadding(top = edges.top, bottom = gap + edges.bottom)
            insets
        }
    }

    /** The button that offers the orders for the notes. */
    val orders: View?
        get() = pane.root.findViewById(R.id.board_order)

    /** The card of note [id], when it is on screen. */
    private fun card(id: String) = pane.card(id)

    fun shut() = closeDrawer(drawer)

    /** Puts the keyboard away if it was for the search. */
    fun leaveSearch() = pane.leaveField()

    private fun turn(to: String) {
        shut()
        page.events.menu(to)
    }

    private fun sync() {
        shut()
        page.events.retry()
    }

    private fun help() {
        shut()
        postDelayed(look::openHelp, 250)
    }

    private fun listShortcuts() {
        shut()
        page.events.menu("shortcuts")
    }

    /** Carries out the shortcut a keyboard sent, if it is one the board has a use for. */
    fun press(event: KeyEvent): Boolean {
        if (editor != null) return false
        val ctrl = event.isCtrlPressed
        val alone = look.lettersAct
        val shift = event.isShiftPressed
        val chosen = page.chosen
        when (event.keyCode) {
            KeyEvent.KEYCODE_M ->
                when {
                    !ctrl -> return false
                    isDrawerOpen(drawer) -> shut()
                    else -> openDrawer(drawer)
                }
            KeyEvent.KEYCODE_2 -> if (shift && (ctrl || alone)) help() else return false
            KeyEvent.KEYCODE_SLASH ->
                when {
                    !ctrl && !alone -> return false
                    shift -> page.events.menu("shortcuts")
                    page.searching -> pane.writeQuery()
                    else -> page.events.search(true)
                }
            KeyEvent.KEYCODE_N -> return ctrl && create("text")
            KeyEvent.KEYCODE_C -> return alone && create("text")
            KeyEvent.KEYCODE_L -> return (ctrl || alone) && create("list")
            KeyEvent.KEYCODE_G -> if (ctrl) page.events.switchLayout() else return false
            KeyEvent.KEYCODE_COMMA,
            KeyEvent.KEYCODE_PERIOD -> {
                if (!ctrl || !shift || beside == null) return false
                beside.step(on = event.keyCode == KeyEvent.KEYCODE_PERIOD)
            }
            KeyEvent.KEYCODE_J,
            KeyEvent.KEYCODE_K -> {
                val back = event.keyCode == KeyEvent.KEYCODE_K
                return (ctrl || alone) && if (shift) pane.shift(back) else pane.step(back)
            }
            KeyEvent.KEYCODE_D -> {
                if (!ctrl && !alone || chosen.isEmpty()) return false
                page.events.menu(if (page.place.trash) "purge" else "confirmTrash")
            }
            KeyEvent.KEYCODE_E -> if (ctrl || alone) change("archive") else return false
            KeyEvent.KEYCODE_F ->
                if (!ctrl && (alone || event.isAltPressed)) change("pin") else return false
            KeyEvent.KEYCODE_Z -> return ctrl && !shift && page.notices.undo()
            else -> return false
        }
        return true
    }

    private fun create(kind: String): Boolean {
        if (!page.creates) return false
        page.events.expand(false)
        page.events.create(kind)
        return true
    }

    /** Does [action] to the chosen notes, or else to the one whose card has the focus. */
    private fun change(action: String) {
        val notes = page.chosen.ifEmpty { listOfNotNull(pane.focused) }
        if (notes.isNotEmpty() && !page.place.trash) page.events.mutate(action, notes)
    }

    fun show(new: BoardPage) {
        val last = page
        page = new
        if (new.tags != last.tags || new.place != last.place) rows.show(new.tags, next ?: new.place)
        if (new.locked != last.locked) lock()
        beside?.turn()
        showEditor(slides = true)
        if (new.place == last.place) return pane.show(new)
        // One beside the board would outlive the section that it came up over.
        new.notices.leave()
        val old = pane.root
        pane = build()
        panes.addView(pane.root, 0)
        panes.requestApplyInsets()
        // The list keeps a view that leaves in an animation on top until the animation is over.
        if (new.place.slides) {
            pane.root.startAnimation(AnimationUtils.loadAnimation(look, R.anim.board_enter))
            old.startAnimation(AnimationUtils.loadAnimation(look, R.anim.board_leave))
        }
        panes.removeView(old)
    }

    override fun dispatchApplyWindowInsets(insets: WindowInsets): WindowInsets =
        super.dispatchApplyWindowInsets(insets).also { layOutAgain() }

    /** Brings "Edit labels" in or out. As in Keep it is under the drawer, which may be closing. */
    private fun showEditor(slides: Boolean) {
        val memory = page.labelling
        val open = editor
        if (memory != null && open == null) {
            val new =
                LabelEditor(look, page.book, memory, { page.events.closeLabels() }) {
                    page.events.menu("deleteLabel/$it")
                }
            editor = new
            val still = beside?.shared == true
            val over = Cover(content, new.root, still) { page.events.closeLabels() }
            over.enter(back = !slides)
            cover = over
        } else if (memory == null && open != null) {
            editor = null
            cover?.leave()
        } else open?.show()
        if (stage.covered != (memory != null)) stage.covered = memory != null
    }

    private fun head(place: BoardPlace) {
        page.events.choose(emptySet())
        next = place.takeIf { it != page.place }
        rows.show(page.tags, place)
        closeDrawer(drawer)
    }

    private fun build(): BoardPane {
        val open = { openDrawer(drawer) }
        val columns = { beside?.columns ?: resources.getInteger(R.integer.board_columns) }
        return if (page.place.home) HomePane(look, panes, page, columns, open)
        else SectionPane(look, panes, page, columns, open)
    }

    private val BoardPlace.slides
        get() = section == R.string.archive || section == R.string.labels
}

/** Notes: a search bar over the list, which grows into the search field or the selection bar. */
internal class HomePane(
    context: BoardContext,
    parent: ViewGroup,
    first: BoardPage,
    columns: () -> Int,
    openDrawer: () -> Unit,
) : BoardPane(context, parent, R.layout.board_home, first, columns) {
    private val searchBar: SearchBar = root.findViewById(R.id.board_search_bar)
    private val scrim: View = root.findViewById(R.id.board_scrim)
    private val menu: View = root.findViewById(R.id.board_menu)
    private val account: ViewGroup = root.findViewById(R.id.board_account)

    /** The bar's buttons join it when the lockup has played. */
    private var greeting = first.entrance == Entrance.Launch

    init {
        menu.setOnClickListener { openDrawer() }
        account.setOnClickListener { events.menu("account") }
        val letter: TextView = root.findViewById(R.id.board_initial)
        // The reference drops what the second of these gaps has over a whole pixel.
        val gap = context.pixels(3f) + (6 * context.resources.displayMetrics.density).toInt()
        letter.show(page.account, context.pixels(48f) - 2 * gap)
        val disc =
            AccountDisc(account, letter, { page.accounts }) { forward, refused ->
                events.turnAccount(forward, refused)
            }
        if (first.entrance == Entrance.Swipe) disc.arrive()
        searchBar.textView.keepType(16f)
        searchBar.inflateMenu(R.menu.board_home)
        searchBar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.board_renew -> renew()
                R.id.board_order -> events.sort()
                else -> events.switchLayout()
            }
            true
        }
        searchBar.setOnClickListener { events.search(true) }
        bar.isLiftOnScroll = true
        bar.liftOnScrollTargetViewId = R.id.board_list
        bar.setLiftOnScrollColor(
            ColorStateList.valueOf(context.themeColor(colorSurfaceContainerHighest))
        )
        bar.setBackgroundColor(context.themeColor(colorSurfaceContainer))
        val fill = context.themeColor(colorSurfaceContainer)
        search.backgroundTintList = ColorStateList.valueOf(fill)
        if (beside) selection.backgroundTintList = ColorStateList.valueOf(fill)
        if (greeting) greet() else searchBar.centerView = null
        start()
    }

    private fun greet() {
        searchBar.addOnLoadAnimationCallback(
            object : SearchBar.OnLoadAnimationCallback() {
                override fun onAnimationEnd() {
                    searchBar.centerView = null
                    greeting = false
                    showMenu()
                }
            }
        )
        // As in Keep the bar's text is still there in the first frame.
        root.doOnPreDraw { searchBar.post(searchBar::startOnLoadAnimation) }
    }

    /** From the first selection on this also hides the darker color of a bar over notes. */
    private fun tint(color: Int) {
        bar.backgroundTintList = ColorStateList.valueOf(context.themeColor(color))
    }

    override fun steady(on: Boolean) {
        bar.isLiftOnScroll = !on
        bar.requestLayout()
    }

    override fun inset(insets: Insets) {
        super.inset(insets)
        // What was at the very top stays there, wherever that is now.
        val atTop = list.isNotEmpty() && !list.canScrollVertically(-1)
        list.updatePadding(top = insets.top + context.pixels(80f))
        if (atTop) list.scrollToPosition(0)
        header.updateLayoutParams<ViewGroup.MarginLayoutParams> {
            topMargin = insets.top
            leftMargin = insets.left
            rightMargin = insets.right
        }
        scrim.updateLayoutParams { height = insets.top }
    }

    override fun showMenu() {
        val offered = !greeting && !selecting
        searchBar.menu.offerRefresh(offered)
        searchBar.menu.offerLayout(offered)
        searchBar.menu.findItem(R.id.board_order).apply {
            setIcon(
                when {
                    page.order == NoteOrder.CUSTOM -> R.drawable.board_sort
                    page.ascending -> R.drawable.board_sort_up
                    else -> R.drawable.board_sort_down
                }
            )
            isVisible = offered
        }
        account.contentDescription =
            context.signedInAs(page.account) + "\n" + context.getString(R.string.a11y_account)
    }

    override fun showSearch(on: Boolean) {
        scrim.isVisible = on
        for (view in listOf(menu, account)) view.importantForAccessibility =
            if (on) View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        if (on) searchBar.expand(search, bar, !root.isLaidOut)
        else if (searchBar.collapse(search, bar)) search.hold()
    }

    override fun showSelection(on: Boolean) {
        if (!beside) {
            steady(on)
            tint(if (on) colorSurfaceBright else colorSurfaceContainer)
        }
        when {
            page.searching -> {
                search.isInvisible = on
                selection.isVisible = on
                // An earlier morph may have left the bar round and its buttons transparent.
                selection.children.forEach { it.alpha = 1f }
                (selection.background as? MaterialShapeDrawable)?.setCornerSize(0f)
            }
            on -> searchBar.expand(selection, bar, !root.isLaidOut)
            else -> searchBar.collapse(selection, bar)
        }
        // As in Keep it says what it searches in only from then on.
        if (!on) searchBar.contentDescription = context.getString(R.string.notes)
    }
}

/** Reminders, Archive, Trash, Templates or a label, under a plain app bar. */
internal class SectionPane(
    context: BoardContext,
    parent: ViewGroup,
    first: BoardPage,
    columns: () -> Int,
    openDrawer: () -> Unit,
) : BoardPane(context, parent, R.layout.board_section, first, columns) {
    private val toolbar: MaterialToolbar = root.findViewById(R.id.board_toolbar)

    init {
        toolbar.setNavigationOnClickListener { openDrawer() }
        toolbar.inflateMenu(R.menu.board_section)
        toolbar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.board_renew -> renew()
                R.id.board_search -> events.search(true)
                R.id.board_to_list,
                R.id.board_to_grid -> events.switchLayout()
                R.id.board_empty_trash -> events.menu("emptyTrash")
                R.id.board_rename_label -> events.menu("renameLabel/" + page.place.label)
                R.id.board_delete_label -> events.menu("deleteLabel/" + page.place.label)
            }
            true
        }
        list.updatePadding(top = dimension(R.dimen.board_top))
        if (beside) bar.setBackgroundColor(context.themeColor(colorSurfaceContainer))
        start()
    }

    override fun inset(insets: Insets) {
        super.inset(insets)
        header.updateLayoutParams<ViewGroup.MarginLayoutParams> {
            leftMargin = insets.left
            rightMargin = insets.right
        }
    }

    override fun showMenu() {
        toolbar.write(page.title, 18f)
        val label = page.place.section == R.string.labels && !selecting
        val trash = page.place.trash
        toolbar.menu.offerRefresh(!trash)
        toolbar.menu.offerLayout(!trash)
        toolbar.menu.findItem(R.id.board_search).isVisible = !trash
        toolbar.menu.findItem(R.id.board_rename_label).isVisible = label
        toolbar.menu.findItem(R.id.board_delete_label).isVisible = label
        toolbar.menu.findItem(R.id.board_empty_trash).isVisible = trash && !page.empty && !selecting
    }

    override fun showSearch(on: Boolean) {
        search.isVisible = on
        toolbar.isVisible = !on
    }

    override fun showSelection(on: Boolean) {
        (if (page.searching) search else toolbar).isInvisible = on
        selection.isInvisible = !on
        if (!on) toolbar.contentDescription = context.getString(page.place.section)
        steady(on)
    }

    override fun steady(on: Boolean) {
        bar.setLiftableOverrideEnabled(on)
        if (on) bar.isLifted = true
    }
}

/**
 * The app's name, which fades through the search bar as the app opens. As in Keep that happens at
 * most once in ten minutes; at other times the bar gets its text and buttons right away.
 */
internal class Lockup(context: Context, attrs: AttributeSet?) :
    AppCompatTextView(context, attrs), AnimatableView {
    private val prefs = context.getSharedPreferences("lockup", Context.MODE_PRIVATE)
    private var fades: Animator? = null

    init {
        wearName(context)
    }

    override fun startAnimation(listener: AnimatableView.Listener) {
        val now = System.currentTimeMillis()
        if (now - prefs.getLong("played", 0) in 0 until TimeUnit.MINUTES.toMillis(10)) {
            isVisible = false
            return listener.onAnimationEnd()
        }
        prefs.edit { putLong("played", now) }
        alpha = 0f
        isVisible = true
        val enter = ObjectAnimator.ofFloat(this, View.ALPHA, 0f, 1f).setDuration(500)
        enter.startDelay = 300
        val leave = ObjectAnimator.ofFloat(this, View.ALPHA, 1f, 0f).setDuration(233)
        leave.startDelay = 1100
        fades =
            AnimatorSet().apply {
                playSequentially(enter, leave)
                doOnEnd {
                    isVisible = false
                    listener.onAnimationEnd()
                }
                start()
            }
    }

    override fun stopAnimation() {
        fades?.cancel()
        isVisible = false
    }
}

/** Sets a text like the reference's product names, which do not grow with the size of the text. */
internal fun TextView.wearName(look: Context) {
    keepType(20f, display = true)
    setTextSize(TypedValue.COMPLEX_UNIT_DIP, 20f)
    if (look is BoardContext) setTextColor(look.lockupColor)
}

/** Opens the pages that tell how to use OpenKeep. */
internal fun Context.openHelp() {
    val page = Intent(Intent.ACTION_VIEW, getString(R.string.help_url).toUri())
    // Nothing on the device may be able to.
    runCatching { startActivity(page) }
}
