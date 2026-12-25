package dev.openkeep.android

import android.content.SharedPreferences
import android.content.res.Resources
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.Html
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.retain.retain
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.edit
import androidx.core.view.doOnLayout
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import java.text.Collator
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

/**
 * The board: decides which notes are on screen and in what order, and hands them to [BoardView],
 * which draws them with the View classes Keep itself is made of. The open [note] lies over it or
 * beside it, but under its drawer and "Edit labels", and is asked to [leave] when somebody goes to
 * another section. While it has the board [covered], the cards follow the notes at their leisure.
 * Another app may have [wanted] something looked for, which is what the board begins with.
 */
@Composable
internal fun Board(
    account: Account,
    notes: List<JSONObject>,
    book: LabelBook,
    selected: Set<String>,
    select: (Set<String>) -> Unit,
    open: (String) -> Unit,
    create: (JSONObject, String) -> Unit,
    receive: (String, List<Uri>) -> Unit,
    save: (JSONObject, JSONObject) -> Unit,
    menu: (String) -> Unit,
    busy: Boolean,
    loading: Boolean,
    @StringRes status: Int,
    sync: () -> Unit,
    mutate: (String, List<JSONObject>) -> Unit = { _, _ -> },
    notices: Notices = remember { Notices() },
    look: BoardContext = boardContext(),
    stage: NoteStage = remember { CoverStage(look) },
    covered: Boolean = false,
    labelling: Bundle? = null,
    closeLabels: () -> Unit = {},
    leave: () -> Unit = {},
    entrance: Entrance = Entrance.Launch,
    first: BoardPlace = BoardPlace(R.string.notes),
    wanted: String = "",
    accounts: Int = 1,
    turnAccount: (Boolean, () -> Unit) -> Unit = { _, _ -> },
    note: @Composable () -> Unit = {},
) {
    // To lay the cards out anew for every letter that is typed would slow the typing.
    val rested =
        if (stage is PaneStage) paced(notes, stage.shown) else rested(notes, wait = covered)
    val context = LocalContext.current
    val resources = LocalResources.current
    val prefs = remember { Account.prefs(context) }
    val labels = book.labels
    var grid by remember { mutableStateOf(prefs.getBoolean("grid", true)) }
    var compact by remember { mutableStateOf(prefs.getBoolean("compact", false)) }
    var order by remember { mutableIntStateOf(prefs.getInt("order", NoteOrder.CUSTOM)) }
    var ascending by remember {
        mutableStateOf(prefs.getBoolean("ascending", order == NoteOrder.TITLE))
    }
    // Settings changes these from a window over the board.
    DisposableEffect(prefs) {
        val listener =
            SharedPreferences.OnSharedPreferenceChangeListener { _, _ ->
                compact = prefs.getBoolean("compact", false)
                order = prefs.getInt("order", NoteOrder.CUSTOM)
                ascending = prefs.getBoolean("ascending", order == NoteOrder.TITLE)
            }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    var arriving by rememberSaveable { mutableStateOf<Entrance?>(entrance) }
    LaunchedEffect(Unit) { arriving = null }
    var section by rememberSaveable { mutableIntStateOf(first.section) }
    var label by rememberSaveable { mutableStateOf(first.label) }
    var searching by rememberSaveable { mutableStateOf(wanted.isNotEmpty()) }
    /** Whether that is the search another app asked for. As in Keep, Back leads to that app. */
    var foreign by rememberSaveable { mutableStateOf(searching) }
    var query by rememberSaveable { mutableStateOf(wanted) }
    var asked by rememberSaveable { mutableStateOf(wanted) }
    var filter by rememberSaveable { mutableStateOf("") }
    // As in Keep, the menu of the "+" button and the orders stay when the device is turned. The
    // orders go when the app leaves the screen.
    var expanded by retain { mutableStateOf(false) }
    var sorting by rememberSaveable { mutableStateOf(false) }
    val activity = LocalActivity.current
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        if (activity?.isChangingConfigurations != true) sorting = false
    }
    var banner by remember { mutableStateOf(!prefs.getBoolean("trash_banner_closed", false)) }

    // As in Keep a text is looked for once nobody has typed for a moment. Without a text the tiles
    // are back, even if it was one of them that led to where it was typed.
    LaunchedEffect(query) {
        if (query == asked) return@LaunchedEffect
        delay(TYPING_MS)
        asked = query
        if (query.isEmpty()) filter = ""
    }

    val place = BoardPlace(section, label)
    val names = remember(labels) { labels.associate { it.id to it.name } }
    val problem = if (status == 0) null else stringResource(status)
    val time = reminderTime(rested)
    val rows =
        remember(
            rested,
            time,
            names,
            place,
            searching,
            asked,
            filter,
            order,
            ascending,
            problem,
            banner,
            resources,
        ) {
            val sections =
                if (searching) rested.found(place, asked, filter, names)
                else rested.listed(place, order, ascending)
            buildList {
                if (problem != null) add(BoardRow.Problem(problem))
                if (place.trash && banner && sections.isNotEmpty()) {
                    val days = prefs.getInt("trash_retention_days", 7)
                    add(
                        BoardRow.Banner(
                            if (days == 7) resources.getString(R.string.trash_banner_week)
                            else resources.getString(R.string.trash_banner_days, days)
                        )
                    )
                }
                for (part in sections) {
                    if (part.title != null) add(part.heading(resources))
                    part.notes.mapTo(this) { BoardRow.Note(it) }
                }
            }
        }

    fun leaveSearch() {
        searching = false
        foreign = false
        query = ""
        asked = ""
        filter = ""
    }
    fun go(place: BoardPlace) {
        section = place.section
        label = place.label
        leaveSearch()
        select(emptySet())
    }
    // The label on screen may be deleted here or elsewhere.
    LaunchedEffect(label, names, loading) {
        if (label.isNotEmpty() && !loading && label !in names) go(BoardPlace(R.string.notes))
    }

    // Calls in here reach the parameters and functions above, not the members they share a name
    // with: Kotlin looks through local names first.
    val events =
        object : BoardEvents {
            override fun open(id: String) {
                select(emptySet())
                open(id)
            }

            override fun choose(ids: Set<String>) = select(ids)

            override fun reorder(before: List<String>, after: List<String>): Boolean {
                val moved = notes.reordered(before, after) ?: return false
                for (note in moved) save(note, notes.first { it.id == note.id })
                return true
            }

            override fun go(place: BoardPlace) {
                leave()
                go(place)
            }

            override fun search(on: Boolean) {
                if (on) searching = true else leaveSearch()
            }

            override fun query(text: String) {
                query = text
            }

            override fun filter(key: String) {
                filter = key
            }

            override fun switchLayout() {
                grid = !grid
                prefs.edit { putBoolean("grid", grid) }
            }

            override fun sort() {
                sorting = true
            }

            override fun refresh() = sync()

            override fun retry() = sync()

            override fun closeBanner() {
                banner = false
                prefs.edit { putBoolean("trash_banner_closed", true) }
            }

            override fun expand(on: Boolean) {
                expanded = on
            }

            override fun create(kind: String) {
                val note = newNote(kind == "list")
                if (label.isNotEmpty()) note.put("labelIds", JSONArray().put(label))
                if (section == R.string.templates) note.put("isTemplate", true)
                create(note, kind)
            }

            override fun create(text: String, pictures: List<Uri>) = receive(text, pictures)

            override fun mutate(action: String, notes: List<JSONObject>) = mutate(action, notes)

            override fun menu(page: String) = menu(page)

            override fun turnAccount(forward: Boolean, refused: () -> Unit) =
                turnAccount(forward, refused)

            override fun closeLabels() = closeLabels()
        }
    val chosen = remember(notes, selected) { notes.filter { it.id in selected } }
    val page =
        BoardPage(
            entrance = arriving,
            account = account,
            accounts = accounts,
            dark = look.dark,
            place = place,
            title = names[label] ?: stringResource(section),
            rows = rows,
            notes = rested,
            book = book,
            labelling = labelling,
            chosen = chosen,
            searching = searching,
            query = query,
            asked = asked,
            filter = filter,
            hint =
                if (filter.isEmpty()) stringResource(R.string.search)
                else filterHint(filter, names, notes),
            layout =
                when {
                    grid -> BoardLayout.Grid
                    compact -> BoardLayout.Compact
                    else -> BoardLayout.List
                },
            order = order,
            ascending = ascending,
            busy = busy,
            loading = loading,
            expanded = expanded,
            hidden = stage.hidden,
            locked = labelling != null || stage.covers,
            windows =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S_V2 &&
                    (stage is PaneStage || activity?.isInMultiWindowMode == true),
            notices = notices,
            events = events,
        )

    BackHandler(searching && !foreign || selected.isNotEmpty() || section != R.string.notes) {
        when {
            selected.isNotEmpty() -> select(emptySet())
            searching -> leaveSearch()
            else -> go(BoardPlace(R.string.notes))
        }
    }
    val view = remember { BoardView(look, page, stage) }
    AndroidView({ view }, Modifier.fillMaxSize()) {
        Snapshot.withoutReadObservation { view.show(page) }
    }
    note()
    // Nobody sees the board any more, so nothing is chosen or looked for there.
    if (stage.full == true)
        LaunchedEffect(Unit) {
            select(emptySet())
            view.leaveSearch()
        }
    // The last one to come here answers. These can also come over an open note, or beside it.
    if (expanded) BackHandler { expanded = false }
    if (labelling != null) BackHandler { closeLabels() }
    if (view.drawerOpen) BackHandler { view.shut() }
    DisposableEffect(view) {
        val shortcuts = (activity as? MainActivity)?.shortcuts
        shortcuts?.board = view::press
        onDispose { shortcuts?.board = null }
    }
    if (sorting)
        DisposableEffect(view) {
            var offer: SortOffer? = null
            var over = false
            // Closed along with a board that is being replaced, they are still wanted.
            val gone = { if (!over) sorting = false }
            // On a board made anew the button they hang from is yet to take its place.
            view.doOnLayout {
                if (over) return@doOnLayout
                offer =
                    SortOffer(view.context, view.orders, order, ascending, gone) { value, up ->
                        prefs.edit { putInt("order", value).putBoolean("ascending", up) }
                    }
            }
            onDispose {
                over = true
                offer?.close()
            }
        }
}

/** [value] as it is, or if that may [wait], as it was when it last stayed the same for a while. */
@Composable
private fun <T> rested(value: T, wait: Boolean): T {
    var last by remember { mutableStateOf(value) }
    LaunchedEffect(value, wait) {
        if (wait) delay(REST_MS)
        last = value
    }
    return if (wait) last else value
}

/** [notes], with the [open] one as it was at some moment within the last second. */
@Composable
private fun paced(notes: List<JSONObject>, open: String?): List<JSONObject> {
    val now by rememberUpdatedState(notes.find { it.id == open })
    var last by remember { mutableStateOf(now) }
    LaunchedEffect(open) {
        snapshotFlow { now }
            .collect {
                last = it
                delay(REST_MS)
            }
    }
    val shown = last
    return remember(notes, shown) {
        if (shown == null || shown.id != open) notes
        else notes.map { if (it.id == open) shown else it }
    }
}

private const val REST_MS = 1000L
private const val TYPING_MS = 200L

/** Notes that share a heading, or that have none. */
internal class BoardSection(@param:StringRes val title: Int?, val notes: List<JSONObject>) {
    fun heading(resources: Resources): BoardRow.Heading {
        val spoken =
            when (title) {
                R.string.pinned -> R.plurals.section_pinned
                R.string.others -> R.plurals.section_others
                R.string.archive -> R.plurals.section_archived
                else -> null
            }
        val name = resources.getString(title!!)
        return BoardRow.Heading(
            name,
            spoken?.let { resources.getQuantityString(it, notes.size, notes.size) } ?: name,
        )
    }
}

private fun JSONObject.trashed() = !isNull("trashedAt")

private fun JSONObject.archived() = optBoolean("archived")

internal fun JSONObject.template() = optBoolean("isTemplate")

private val byLastEdit =
    compareByDescending<JSONObject> { it.optString("updatedAt") }.then(byPosition)

/**
 * What [place] shows, in Keep's order. The one the reader chose ([order] and its direction) counts
 * on the board itself; the other screens have an order of their own.
 */
internal fun List<JSONObject>.listed(
    place: BoardPlace,
    order: Int,
    ascending: Boolean,
): List<BoardSection> {
    val live = filterNot { it.trashed() || it.template() }
    val chosen =
        when (order) {
            NoteOrder.EDITED -> compareBy<JSONObject> { it.optString("updatedAt") }
            NoteOrder.CREATED -> compareBy { it.optString("createdAt") }
            NoteOrder.TITLE -> byTitle()
            else -> byPosition
        }.let { if (order == NoteOrder.CUSTOM || ascending) it else it.reversed() }
    val sections =
        when (place.section) {
            R.string.trash ->
                listOf(BoardSection(null, filter { it.trashed() }.sortedWith(byLastEdit)))
            R.string.templates ->
                listOf(
                    BoardSection(null, filter { !it.trashed() && it.template() }.sortedWith(chosen))
                )
            R.string.archive ->
                listOf(BoardSection(null, live.filter { it.archived() }.sortedWith(byPosition)))
            R.string.reminders ->
                listOf(
                    BoardSection(
                        null,
                        live.filter { it.reminder()?.isComplete() == false }.sortedWith(byDue),
                    )
                )
            R.string.labels -> {
                val tagged = live.filter { place.label in it.ids() }.sortedWith(byPosition)
                val (archived, rest) = tagged.partition { it.archived() }
                rest.pinnedFirst() + BoardSection(R.string.archive, archived)
            }
            else -> live.filterNot { it.archived() }.sortedWith(chosen).pinnedFirst()
        }
    return sections.filter { it.notes.isNotEmpty() }
}

/** Pinned notes under a heading of their own; without any, the others need none either. */
private fun List<JSONObject>.pinnedFirst(): List<BoardSection> {
    val (pinned, others) = partition { it.optBoolean("pinned") }
    if (pinned.isEmpty()) return listOf(BoardSection(null, others))
    return listOf(BoardSection(R.string.pinned, pinned), BoardSection(R.string.others, others))
}

private fun byTitle(): Comparator<JSONObject> {
    val collator = Collator.getInstance().apply { strength = Collator.PRIMARY }
    return Comparator<JSONObject> { a, b ->
            collator.compare(a.optString("title"), b.optString("title"))
        }
        .then(byPosition)
}

private val byDue = compareBy<JSONObject> { it.reminder()?.due() }.then(byPosition)

/**
 * The search results: as in Keep they come from everywhere, whichever screen the search began on,
 * with the notes edited last at the top. Words are not looked for in the trash, only a tile alone
 * finds what is there. Templates are only found among templates.
 */
internal fun List<JSONObject>.found(
    place: BoardPlace,
    query: String,
    filter: String,
    labels: Map<String, String>,
): List<BoardSection> {
    if (query.isEmpty() && filter.isEmpty()) return emptyList()
    val templates = place.section == R.string.templates
    val found =
        filter {
                it.template() == templates &&
                    (query.isEmpty() || !it.trashed()) &&
                    (filter.isEmpty() || it.hasFilter(filter)) &&
                    it.matchesQuery(query, labels)
            }
            .sortedWith(byLastEdit)
    val (trashed, live) = found.partition { it.trashed() }
    val (archived, active) = live.partition { it.archived() }
    return listOf(
            BoardSection(null, active),
            BoardSection(R.string.archive, archived),
            BoardSection(R.string.trash, trashed),
        )
        .filter { it.notes.isNotEmpty() }
}

/**
 * The notes to save after a drag took the ids [before] to the order [after]: each one whose place
 * changed takes the position of the note that was there. Null when one has no position yet, which
 * the server gives it on the first sync.
 */
internal fun List<JSONObject>.reordered(
    before: List<String>,
    after: List<String>,
): List<JSONObject>? {
    val byId = associateBy { it.id }
    return before
        .zip(after)
        .filter { (old, new) -> old != new }
        .map { (old, new) ->
            val position = byId[old]?.optString("position").orEmpty()
            val note = byId[new] ?: return null
            if (position.isEmpty() || !note.has("position")) return null
            note.cloneNote().put("position", position)
        }
}

internal fun JSONObject.plain() =
    Html.fromHtml(optString("bodyHtml"), Html.FROM_HTML_MODE_COMPACT).toString().trim()
