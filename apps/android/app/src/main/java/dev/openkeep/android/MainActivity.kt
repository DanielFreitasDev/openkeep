package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color.TRANSPARENT
import android.net.Uri
import android.os.Bundle
import android.view.KeyEvent
import android.view.KeyboardShortcutGroup
import android.view.Menu
import androidx.activity.SystemBarStyle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.retain.retain
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.createLifecycleAwareWindowRecomposer
import androidx.compose.ui.res.*
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewModelScope
import java.time.Instant
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.consumeEach
import kotlinx.coroutines.flow.drop
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : FragmentActivity() {
    internal val shortcuts = Shortcuts()

    private fun restored() = runCatching { Account.restore(applicationContext) }.getOrNull()

    /** Goes to the account that whoever opened this window has in mind, if it is still here. */
    private fun follow(account: String) {
        val saved = Account.saved(applicationContext)
        if (account != Account.active(this) && saved.any { it.key == account })
            Account.select(applicationContext, account)
    }

    @SuppressLint("RestrictedApi") // Only AndroidX's own activity is, which this one is based on.
    override fun dispatchKeyEvent(event: KeyEvent) =
        shortcuts.press(event) || super.dispatchKeyEvent(event)

    override fun onProvideKeyboardShortcuts(
        groups: MutableList<KeyboardShortcutGroup>,
        menu: Menu?,
        deviceId: Int,
    ) {
        if (hasKeyboard) groups += shortcutHelp()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Settings creates the activity anew after changing this.
        val dark = isDark
        // Material's pickers of a date and a time are fragments: they take their looks from here.
        setTheme(boardTheme(dark))
        theme.dress(dark)
        layoutInflater.factory2 = BoardFactory
        super.onCreate(savedInstanceState)
        // Not auto(): that follows the device where the app has a theme of its own, and lays a band
        // behind the buttons of the system.
        val bars =
            if (dark) SystemBarStyle.dark(TRANSPARENT)
            else SystemBarStyle.light(TRANSPARENT, TRANSPARENT)
        enableEdgeToEdge(bars, bars)
        slowMotionForMeasurement()
        // Begun this early because the first frame takes its time as well.
        val restoring =
            lifecycleScope.async(Dispatchers.IO) {
                launch { KeepFonts.await(applicationContext) }
                if (!Things.isLoaded)
                    launch {
                        runCatching {
                            val words = assets.open("things-lexicon.json")
                            Things.load(words.bufferedReader().use { it.readText() })
                        }
                    }
                if (savedInstanceState == null) intent.data?.account?.let(::follow)
                restored()
            }
        // The launch screen stays until there is something to show in its place.
        var waiting = true
        val reveal = { waiting = false }
        val content = findViewById<android.view.View>(android.R.id.content)
        // A window that lives through recreate() goes back to fitting the content between the
        // system
        // bars, and Android 15 ignores the call that forbids it. This flag still does.
        @Suppress("DEPRECATION")
        content.systemUiVisibility = android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        content.viewTreeObserver.addOnPreDrawListener(
            object : android.view.ViewTreeObserver.OnPreDrawListener {
                override fun onPreDraw(): Boolean {
                    // The window can outlive the activity, for one while the screen is split.
                    val done = !waiting || isDestroyed
                    if (done) content.viewTreeObserver.removeOnPreDrawListener(this)
                    return done
                }
            }
        )
        setContent {
            val scheme = openKeepColors(dark)
            // What has been read is still there after a turn of the device, before the first frame.
            var ready by retain { mutableStateOf(false) }
            val density = LocalDensity.current
            val typography = remember(ready, density) { density.keepTypography() }
            MaterialTheme(
                colorScheme = scheme,
                typography = typography,
                motionScheme = MotionScheme.expressive(),
            ) {
                var account by retain { mutableStateOf<Account?>(null) }
                var accounts by rememberSaveable { mutableStateOf(false) }
                var adding by rememberSaveable { mutableStateOf(false) }
                var entrance by remember { mutableStateOf(Entrance.Launch) }
                var requestHandled by rememberSaveable { mutableStateOf(false) }
                val scope = rememberCoroutineScope()
                fun complete(next: Account?, by: Entrance = Entrance.Launch) {
                    if (next != null && intent.getBooleanExtra(SIGN_IN, false)) {
                        setResult(RESULT_OK)
                        finish()
                        return
                    }
                    entrance = by
                    account = next
                    accounts = false
                    adding = false
                }
                LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
                    // A browser that signs in leads to the app's own window, not to this one.
                    if (ready && account == null)
                        scope.launch {
                            val next = withContext(Dispatchers.IO) { restored() }
                            if (next != null) complete(next)
                        }
                }
                LaunchedEffect(Unit) {
                    val saved = restoring.await()
                    if (!ready) account = saved
                    ready = true
                    withContext(Dispatchers.IO) {
                        runCatching { dropOldShortcuts(applicationContext) }
                        runCatching { account?.pullTrashDays() }
                    }
                }
                Surface(Modifier.fillMaxSize()) {
                    if (!ready) return@Surface
                    val current = account
                    if (adding || accounts || current == null) SideEffect(reveal)
                    if (adding || current == null)
                        Login(
                            cancel = if (current != null) ({ adding = false }) else null,
                            done = { complete(it) },
                        )
                    else if (accounts)
                        Accounts(
                            current,
                            { accounts = false },
                            {
                                adding = true
                                accounts = false
                            },
                            { complete(it, Entrance.Accounts) },
                        )
                    else
                        key(current.key) {
                            Workspace(
                                current,
                                entrance,
                                if (requestHandled) Intent() else intent,
                                { requestHandled = true },
                                reveal,
                                {
                                    entrance = Entrance.Accounts
                                    accounts = true
                                },
                                {
                                    entrance = Entrance.Accounts
                                    adding = true
                                },
                                ::complete,
                            )
                        }
                }
            }
        }
    }

    companion object {
        /** Whether somebody only has to sign in, and whoever asked for that takes it from there. */
        const val SIGN_IN = "signIn"
    }
}

@Composable
private fun Workspace(
    account: Account,
    entrance: Entrance,
    intent: Intent,
    markHandled: () -> Unit,
    reveal: () -> Unit,
    accounts: () -> Unit,
    signIn: () -> Unit,
    change: (Account, Entrance) -> Unit,
) {
    val c = LocalContext.current
    val resources = androidx.compose.ui.platform.LocalResources.current
    val scope = rememberCoroutineScope()
    val lifecycle = LocalLifecycleOwner.current
    var notes by retain { mutableStateOf(emptyList<JSONObject>()) }
    var selected by
        rememberSaveable(stateSaver = listSaver({ it.toList() }, { it.toSet() })) {
            mutableStateOf(emptySet<String>())
        }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    var start by rememberSaveable { mutableStateOf<Start?>(null) }
    /**
     * The open note, if it was made for that. As in Keep only such a one goes if it stays blank.
     */
    var made by rememberSaveable { mutableStateOf<String?>(null) }
    /** Whether the open note has a pane beside the board, in a window with room for both. */
    val beside = resources.getBoolean(R.bool.board_beside_note)
    val divider = remember { ViewModelProvider(c as FragmentActivity)[Divider::class.java] }
    /**
     * Whether no board lies under the note. That is so for one opened from outside the app: as in
     * Keep, to leave it is to leave the app, unless by the arrow. That one leads to a board, which
     * begins with this [section]. A board beside the note only waits to know that section.
     */
    var alone by rememberSaveable { mutableStateOf(intent.isForNote && !intent.isNewWindow) }
    var section by rememberSaveable { mutableIntStateOf(R.string.notes) }
    /** Whether the note is closed that was all there is to this window. */
    var over by rememberSaveable { mutableStateOf(false) }
    /** The open note, once no other window has it. */
    var claimed by rememberSaveable { mutableStateOf<String?>(null) }
    /** A note that is only made once there is a picture or a recording for it. */
    var planned by rememberSaveable { mutableStateOf<String?>(null) }
    var asksForPicture by rememberSaveable { mutableStateOf(false) }
    /** Whether the next note on stage was opened from the board, which animates it. */
    var animated by remember { mutableStateOf(false) }
    /** A note being created. As in Keep, the board shows it once the editor covers the board. */
    var arriving by remember { mutableStateOf<String?>(null) }
    /** Notes an action just changed, as the screen still shows them until its snackbar is up. */
    var held by remember { mutableStateOf(emptyMap<String, JSONObject>()) }
    /** What to do once the closing note is back in its card. */
    var farewell by remember { mutableStateOf<(suspend () -> Unit)?>(null) }
    var menu by rememberSaveable { mutableStateOf("") }
    /** The notes that a page is about, and whether that is the open one or those on the board. */
    var subject by
        rememberSaveable(stateSaver = listSaver({ it.toList() }, { it.toSet() })) {
            mutableStateOf(emptySet<String>())
        }
    var byNote by rememberSaveable { mutableStateOf(false) }
    var settings by rememberSaveable { mutableStateOf(false) }
    /** The state of "Edit labels" while that is open. */
    var labelling by rememberSaveable { mutableStateOf<Bundle?>(null) }
    /** The state of the label picker while it is open. */
    var picking by rememberSaveable { mutableStateOf<Bundle?>(null) }
    /** The state of the screen of the people on a note while it is open. */
    var sharing by rememberSaveable { mutableStateOf<Bundle?>(null) }
    var status by remember { mutableIntStateOf(0) }
    /** Whether the server was out of reach at the last try. Like Keep, the board says nothing. */
    var offline by remember { mutableStateOf(false) }
    var revision by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    /** Whether something has changed since the sync under way began. */
    var again by remember { mutableStateOf(false) }
    /** Whether the notes are yet to be read from the device, or to reach it for the first time. */
    var loading by retain { mutableStateOf(true) }
    /** Whether they have been read from it. */
    val read = retain { CompletableDeferred<Unit>() }
    /** Whether a note is yet to come on stage, which the launch screen waits for. */
    var expects by remember { mutableStateOf(intent.isForNote || opened != null) }
    if (!expects) SideEffect(reveal)
    val residents = remember { ViewModelProvider(c as FragmentActivity)[Residents::class.java] }
    /** Whether this window is about to go on with another account. */
    var changing by remember { mutableStateOf(false) }
    DisposableEffect(account) {
        // Another window chose another account.
        val listener =
            android.content.SharedPreferences.OnSharedPreferenceChangeListener { _, k ->
                val active = if (k == "active" && !changing) Account.active(c) else null
                if (active != null && active != account.key) (c as? android.app.Activity)?.finish()
            }
        val prefs = Account.prefs(c)
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    val open = remember { ViewModelProvider(c as FragmentActivity)[OpenNote::class.java] }
    val notices = remember { Notices() }
    /** Follows up on something that has just been saved. */
    fun saved() {
        revision++
        NoteWindow.renew(writer = c)
    }
    val labels = retain { mutableStateOf(emptyList<JSONObject>()) }
    val book = remember { LabelBook(account, labels, ::saved) }
    val current = notes.find { it.id == opened }
    fun targets() = notes.filter { it.id in subject }
    suspend fun reload() {
        val start = revision
        val shown = notes
        val (fresh, tags) =
            withContext(Dispatchers.IO) {
                val stored = account.db.notes().filterNot { it.optBoolean("purge") }
                shown.renewed(stored) to account.db.labels()
            }
        if (revision == start) {
            notes = fresh
            book.show(tags)
        }
        loading = fresh.isEmpty() && !account.received
        read.complete(Unit)
    }
    suspend fun refresh() {
        if (busy) {
            again = true
            return
        }
        busy = true
        again = false
        val first = loading
        if (first) notices.hold(resources.getString(R.string.downloading_notes))
        try {
            account.sync { withContext(Dispatchers.Main.immediate) { reload() } }
            status = 0
            // What other accounts have to send may be waiting for a while yet.
            if (offline) schedule(c, anew = true)
            offline = false
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            offline = e is java.io.IOException && e !is ApiFailure
            status =
                when {
                    offline -> 0
                    e is ApiFailure && e.status == 401 -> R.string.expired
                    else -> R.string.conflict
                }
        } finally {
            if (first) notices.release()
            try {
                reload()
            } finally {
                // After a turn of the device it is the next window that goes on waiting.
                if (currentCoroutineContext().isActive) loading = false
                busy = false
            }
        }
        if (again) refresh()
    }
    /** Goes on with [next]. [refused] runs if somebody has signed out of that one meanwhile. */
    fun changeTo(next: Account, by: Entrance, refused: () -> Unit) {
        changing = true
        scope.launch {
            val selected =
                withContext(Dispatchers.IO) {
                    runCatching { Account.select(c, next.key) }.getOrNull()
                }
            if (selected != null) return@launch change(selected, by)
            changing = false
            residents.accounts = withContext(Dispatchers.IO) { Account.saved(c) }
            refused()
        }
    }
    /** A sync somebody asked for: it says when it could not reach the server. */
    fun retry() {
        scope.launch {
            refresh()
            if (offline)
                notices.show(
                    resources.getString(R.string.no_connection),
                    resources.getString(R.string.retry),
                    act = ::retry,
                )
        }
    }
    /** Shows [n] as it is kept now, and has it sent. */
    fun show(n: JSONObject) {
        notes = listOf(n) + notes.filterNot { it.id == n.id }
        saved()
    }
    /** Keeps the new note [n]. */
    fun add(n: JSONObject) {
        account.db.save(n.placeAbove(notes))
        if (n.bell() != null) Alarms.checkSoon(c)
        show(n)
    }
    /** Keeps [n], which was made of the note [old]. */
    fun save(n: JSONObject, old: JSONObject) {
        account.save(n, old)
        if (old.bell() != n.bell()) Alarms.checkSoon(c)
        show(n)
    }
    /**
     * Deletes the note [id] for good unless there is something in it, and may [say] so. Its [media]
     * may still be on its way there.
     */
    suspend fun discard(id: String, media: EditorMedia?, say: Boolean) {
        media?.settle()
        val left = withContext(Dispatchers.IO) { account.db.notes().find { it.id == id } }
        if (left?.isBlankNote() != true) return
        save(left.cloneNote().put("purge", true).put("discard", true), left)
        if (say) notices.show(resources.getString(R.string.empty_note_discarded), inEditor = beside)
    }
    /** Ends what was asked about the open [note], or about the selection and that as well. */
    fun finish(note: Boolean) {
        menu = ""
        picking = null
        sharing = null
        if (!note) selected = emptySet()
    }
    fun close() {
        val id = opened
        val told = farewell
        val media = open.media
        if (id != null && id == made)
            farewell = {
                told?.invoke()
                discard(id, media, say = told == null)
            }
        opened = null
        made = null
        start = null
        claimed = null
        over = alone && !beside
        finish(note = true)
    }
    /** Has the board show the section that the open note is in. */
    fun joinBoard() {
        val note = notes.find { it.id == opened }
        if (alone && note != null)
            section =
                when {
                    !note.isNull("trashedAt") -> R.string.trash
                    note.optBoolean("archived") -> R.string.archive
                    else -> R.string.notes
                }
        alone = false
    }
    /** Goes from the open note to the board. */
    fun goUp() {
        if (beside) return divider.toggle()
        joinBoard()
        close()
    }
    /** Goes back from the open note, which may be out of sight. */
    fun goBack() {
        if (beside && divider.at == Snap.Board) (c as? android.app.Activity)?.moveTaskToBack(true)
        else close()
    }
    /** Goes back to where whoever opened the app for one note came from. */
    fun leave() {
        if (revision > 0) {
            schedule(c)
            Widgets.refreshSoon(c)
        }
        (c as? android.app.Activity)?.finish()
    }
    fun create(n: JSONObject, with: Start? = null) {
        if (opened != null) close()
        selected = emptySet()
        arriving = n.id
        add(n)
        opened = n.id
        made = n.id
        start = with
    }
    /** Opens the new note [n], and has [bring] add to it what there is besides text. */
    fun create(n: JSONObject, bring: EditorMedia.() -> Unit) {
        create(n, Start.Media)
        open.media = EditorMedia(account, open.viewModelScope, n.id).apply(bring)
    }
    /**
     * Makes a note of what was dragged here from another app. Answers whether there was anything.
     */
    fun receive(text: String, pictures: List<Uri>): Boolean {
        if (text.fitting() != text) return false
        val n = newNote().put("bodyHtml", text.plainBody())
        if (pictures.isNotEmpty()) create(n) { addPictures(pictures, MEDIA_MAX) }
        else if (n.isBlankNote()) return false else create(n)
        return true
    }
    val sources =
        rememberSources(notices, inEditor = false, nothing = { if (alone) leave() }) { found ->
            val n = JSONObject(planned ?: return@rememberSources)
            planned = null
            animated = !alone
            create(n) { add(found, MEDIA_MAX) }
        }
    // What was asked for before there is a note may have come to nothing, and said so.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if (intent.action == null && opened == null) expects = false
    }
    fun make(n: JSONObject, kind: String) {
        planned = n.toString()
        when (kind) {
            "image" -> asksForPicture = true
            "camera" -> sources.takePhoto()
            "audio" -> sources.record()
            else -> {
                animated = !alone
                create(n, if (kind == "draw") Start.Drawing else null)
            }
        }
    }
    fun label(targets: List<JSONObject>, id: String, on: Boolean) {
        for (note in targets) {
            val ids = if (on) note.ids() + id else note.ids() - id
            save(note.cloneNote().put("labelIds", JSONArray(ids)), note)
        }
    }
    fun deleteLabel(id: String) {
        val gone = book.delete(id)
        notes =
            notes.map {
                if (it.ids().none(gone::contains)) it
                else it.cloneNote().put("labelIds", JSONArray(it.ids() - gone))
            }
    }
    /** The open note while it is said that another window had to close it. */
    var taken by rememberSaveable { mutableStateOf<String?>(null) }
    val window = remember {
        NoteWindow(c as FragmentActivity, { opened }, { claimed }, { taken = it }, ::close)
    }
    DisposableEffect(window) {
        window.enter()
        onDispose(window::leave)
    }
    LaunchedEffect(window) { window.news.consumeEach { reload() } }
    val outbound =
        rememberLauncherForActivityResult(StartActivityForResult()) {
            if (!byNote) selected = emptySet()
        }
    fun send(note: JSONObject) {
        scope.launch {
            val chooser = withContext(Dispatchers.IO) { account.sending(c, note) }
            runCatching { outbound.launch(chooser) }
        }
    }
    /**
     * Opens one of the app's screens, dialogs or sheets; an empty name closes what is open. The
     * page is [about] some notes, which may be the open [note].
     */
    fun turn(page: String, about: Set<String> = subject, note: Boolean = byNote) {
        menu = ""
        subject = about
        byNote = note
        // As in Keep these end the selection before they begin.
        if (!note && page in setOf("labels", "copy", "docs", "window")) selected = emptySet()
        when (page) {
            "settings" -> settings = true
            "editLabels",
            "newLabel" -> {
                joinBoard()
                labelling = LabelEditor.start(creating = page == "newLabel")
            }
            "labels" -> picking = LabelPicker.start(targets())
            "collab",
            "collab/look",
            "collab/view" ->
                sharing =
                    targets().singleOrNull()?.let {
                        PeopleScreen.start(it, look = "look" in page, view = "view" in page)
                    }
            "send" -> targets().singleOrNull()?.let(::send)
            "window" -> about.singleOrNull()?.let { c.startActivity(windowIntent(c, it)) }
            "shortcuts" -> (c as? android.app.Activity)?.requestShowKeyboardShortcuts()
            else -> menu = page
        }
    }
    /** Says what happened to [old] and offers to undo it. */
    fun announce(
        action: String,
        old: List<JSONObject>,
        inEditor: Boolean = false,
        shown: () -> Unit = {},
    ) {
        val pinned = old.any { it.optBoolean("pinned") }
        val text =
            when {
                action == "pin" -> R.plurals.notes_pinned_unarchived
                action == "restore" -> R.plurals.notes_restored
                action == "trash" ->
                    if (pinned) R.plurals.notes_trashed_unpinned else R.plurals.notes_trashed
                old.all { it.optBoolean("archived") } -> R.plurals.notes_unarchived
                pinned -> R.plurals.notes_archived_unpinned
                else -> R.plurals.notes_archived
            }
        notices.show(
            resources.getQuantityString(text, old.size),
            resources.getString(R.string.ed_undo),
            inEditor,
            shown,
        ) {
            old.forEach { prior ->
                val now = notes.find { it.id == prior.id } ?: return@forEach
                val n = now.cloneNote()
                n.put("archived", prior.optBoolean("archived"))
                n.put("pinned", prior.optBoolean("pinned"))
                n.put("trashedAt", prior.opt("trashedAt") ?: JSONObject.NULL)
                n.put("reminder", prior.opt("reminder") ?: JSONObject.NULL)
                n.put("position", prior.opt("position"))
                save(n, now)
            }
        }
    }
    /** Does [change] to [some] notes, as the open [note] has it or else the board. */
    fun mutate(change: String, some: List<JSONObject>, note: Boolean) {
        val action = change.substringBefore("/reminders")
        // The board may show them as they were a moment ago.
        val all = some.map { item -> notes.find { it.id == item.id } ?: item }
        // As in Keep, what is pinned already has no part in pinning the others.
        val old = all.filterNot { action == "pin" && it.optBoolean("pinned") }.ifEmpty { all }
        if (old.any { it.id in held }) return
        val ids = old.map { it.id }.toSet()
        val archive = !old.all { it.optBoolean("archived") }
        val unarchiving =
            action == "pin" && old.any { it.optBoolean("archived") && !it.optBoolean("pinned") }
        // Keep announces these first and lets the change show only once the snackbar has faded in.
        // It is saved right away all the same, in case the app never gets that far.
        val waiting = action == "archive" || action == "trash" || action == "restore"
        // The open note closes when it is put away, and into its card before that if it does so
        // itself. Its own menus leave it open when they take it out of the archive.
        val puts =
            action == "trash" || action == "purge" || action == "archive" && (archive || !note)
        val leaving = puts && opened in ids
        if (puts) window.claim(ids)
        if (waiting) held = held + old.associateBy { it.id }
        // As in Keep these go to the top, where they keep their order. Only the pin of the open
        // note leaves it in its place.
        val rises = action == "archive" || action == "restore" || action == "pin" && !note
        var top = notes.top()
        for (item in if (rises) old.sortedWith(byPosition.reversed()) else old) {
            val n = item.cloneNote()
            when (action) {
                "pin" -> {
                    val pin = !old.all { it.optBoolean("pinned") }
                    n.put("pinned", pin)
                    if (pin) n.put("archived", false)
                }
                "archive" -> n.put("archived", archive).put("pinned", false)
                "trash" -> {
                    n.put("trashedAt", Instant.now().toString()).put("pinned", false)
                    if (change != action) n.put("reminder", JSONObject.NULL)
                }
                "restore" -> n.put("trashedAt", JSONObject.NULL)
                "purge" -> n.put("purge", true)
                "accept" -> n.put("pendingShareAt", JSONObject.NULL)
                else -> n.put("color", action.substringAfter("color/"))
            }
            if (rises) {
                n.put("position", top)
                top = positionBefore(top)
            }
            save(n, item)
        }
        finish(note)
        val inEditor = note && (beside || !leaving)
        val told = { announce(action, old, inEditor) { held = held - ids } }
        val later = leaving && note
        // There is nobody left to tell when the app goes with the note.
        if (later && waiting && !alone) farewell = { told() }
        if (leaving) close()
        if (waiting && !later || unarchiving) told()
    }
    LaunchedEffect(revision) {
        if (revision > 0) {
            schedule(c)
            delay(950)
            Widgets.refreshSoon(c)
            refresh()
        }
    }
    LaunchedEffect(Unit) {
        mediaChanges.drop(1).collect {
            revision++
            reload()
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { notices.leave() }
    LaunchedEffect(lifecycle) {
        lifecycle.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            if (!changing && Account.active(c) != account.key) {
                (c as? android.app.Activity)?.finish()
                return@repeatOnLifecycle
            }
            launch { residents.accounts = withContext(Dispatchers.IO) { Account.saved(c) } }
            reload()
            if (!account.usesBrowser)
                launch {
                    while (isActive) {
                        account.events().collect {
                            delay(250)
                            refresh()
                        }
                        delay(15000)
                    }
                }
            while (isActive) {
                refresh()
                delay(if (status == 0 && !offline && !account.usesBrowser) 60000 else 15000)
            }
        }
    }
    LaunchedEffect(Unit) {
        markHandled()
        if (!divider.adapt(beside, opened != null)) close()
        // A board that comes up with the note is to have the others by then.
        if (beside) read.await()
        when (intent.action) {
            Intent.ACTION_VIEW -> {
                val note = intent.data?.lastPathSegment
                opened = note
                if (intent.isNewWindow) divider.giveAll()
                if (intent.data?.getQueryParameter("remind") != null) start = Start.Remind
                // It takes a reminder to know the account.
                if (note != null && intent.data?.account == account.key)
                    Alarms.enqueue { Alarms.seen(account, note) }
            }
            CREATE -> {
                val note = newNote(intent.kind == "list")
                val label = intent.data?.label
                val labels = withContext(Dispatchers.IO) { account.db.labels() }
                if (labels.any { it.id == label }) note.put("labelIds", JSONArray().put(label))
                make(note, intent.kind)
            }
        }
        read.await()
        if (beside) joinBoard()
        if (opened == null && beside || opened != null && notes.none { it.id == opened }) {
            alone = false
            expects = false
            divider.uncover()
        }
    }
    val permit = rememberReminderPermit(notes.takeUnless { loading })
    val look = boardContext()
    // A view can only lie in one place.
    val stage =
        remember(alone && !beside) { if (beside) PaneStage(look, divider) else CoverStage(look) }
    val target = current?.id
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    val view = androidx.compose.ui.platform.LocalView.current
    LaunchedEffect(target, stage, over) {
        if (target != null) {
            notices.leave()
            if (target != claimed) {
                taken = null
                window.take(target)
            } else if (window.hasLost(target)) return@LaunchedEffect close()
            claimed = target
        }
        // What is still to be said of the note that this one takes the place of.
        val parting = farewell.takeIf { target != null }
        when {
            target == null -> {
                arriving = null
                if (opened == null && !expects) divider.uncover()
                // Keep puts the keyboard away as the note starts to close.
                c.getSystemService(android.view.inputmethod.InputMethodManager::class.java)
                    .hideSoftInputFromWindow(view.windowToken, 0)
                // A card beside the note keeps the focus, and the first one gets that of the note.
                if (stage.hasFocus()) {
                    (c as? android.app.Activity)?.currentFocus?.clearFocus()
                    focus.clearFocus(force = true)
                    if (!stage.covers && !stage.isInTouchMode) stage.board?.requestFocus()
                }
                val last = farewell
                if (!alone)
                    try {
                        stage.close()
                    } finally {
                        farewell = null
                        // Not in here, where another note may already be on its way.
                        scope.launch(start = CoroutineStart.UNDISPATCHED) { last?.invoke() }
                    }
                else if (over) {
                    stage.clear()
                    last?.invoke()
                    open.media?.settle()
                    leave()
                }
            }
            // Keep animates notes opened from its board; links, shares and restores just appear.
            animated -> {
                divider.makeRoom()
                stage.open(target, new = arriving == target)
            }
            else -> stage.present(target)
        }
        if (parting != null) {
            farewell = null
            parting()
        }
        if (target != null) expects = false
        animated = false
        arriving = null
    }
    val editor =
        @Composable {
            val shown = notes.find { it.id == stage.shown }
            if (shown != null)
                key(shown.id) {
                    Editor(
                        shown,
                        held[shown.id],
                        made = shown.id == arriving,
                        start,
                        account,
                        book,
                        look,
                        stage,
                        notices,
                        ::save,
                        { turn(it, setOf(shown.id), note = true) },
                        { mutate(it, listOf(shown), note = true) },
                        permit,
                        ::close,
                        ::goBack,
                        ::goUp,
                    )
                    if (taken == shown.id && notices.hasEditor)
                        LaunchedEffect(Unit) {
                            val words = resources.getString(R.string.closed_elsewhere)
                            notices.show(words, inEditor = true)
                            // The other window goes, and this one is made anew with its room.
                            delay(NOTICE_MS.toLong())
                            taken = null
                        }
                }
        }
    if (alone && !beside) NoteAlone(stage, notices, editor)
    else if (!alone)
        Board(
            account,
            notes
                .filterNot { it.optBoolean("purge") || it.id == arriving && !beside }
                .map { held[it.id] ?: it },
            book,
            selected,
            { selected = it },
            {
                if (opened == it) divider.makeRoom()
                else if (beside || !stage.closing) {
                    close()
                    animated = true
                    opened = it
                }
            },
            { note, kind -> if (beside || !stage.closing) make(note, kind) },
            { text, pictures ->
                animated = true
                if (!receive(text, pictures))
                    notices.show(resources.getString(R.string.share_failed))
            },
            ::save,
            { turn(it, selected, note = false) },
            busy,
            loading,
            status,
            { if (status == R.string.expired) signIn() else retry() },
            { action, notes -> mutate(action, notes, note = false) },
            notices,
            look,
            stage,
            covered = target != null && stage.covering,
            labelling,
            { labelling = null },
            ::close,
            entrance,
            BoardPlace(section),
            intent.wanted,
            residents.accounts.size,
            { forward, refused ->
                val all = residents.accounts
                val place = all.indexOfFirst { it.key == account.key } + if (forward) 1 else -1
                changeTo(all[place.mod(all.size)], Entrance.Swipe, refused)
            },
            editor,
        )
    if (settings) Settings(account, { revision++ }) { settings = false }
    if (asksForPicture)
        AskWhich(
            look,
            listOf(
                Way(R.drawable.editor_camera, R.string.ed_photo, sources::takePhoto),
                Way(R.drawable.editor_image, R.string.ed_choose_image, sources::pickPictures),
            ),
            title = R.string.ed_image,
        ) {
            asksForPicture = false
        }
    val memory = picking
    if (memory != null) {
        val ids = LabelPicker.notesOf(memory)
        val labelled = notes.filter { it.id in ids }
        PickLabels(book, memory, labelled, { id, on -> label(labelled, id, on) }) { picking = null }
    }
    val people = sharing
    if (people != null) {
        val shared = notes.find { it.id == PeopleScreen.noteOf(people) }
        // After a turn of the device the notes have to be read again first.
        if (shared == null) LaunchedEffect(loading) { if (!loading) sharing = null }
        else
            SharePeople(
                account,
                people,
                shared,
                notes,
                { now, leaving ->
                    sharing = null
                    save(shared.cloneNote().put("collaborators", JSONArray(now)), shared)
                    if (leaving) mutate("trash", listOf(shared), note = true)
                    else {
                        val told = resources.getString(R.string.collab_updated)
                        notices.show(told, inEditor = true, time = 4000)
                    }
                },
                {
                    account.db.forgive(shared.id)
                    scope.launch { reload() }
                },
                { revision++ },
            ) {
                sharing = null
            }
    }
    if (menu == "account")
        ShowAccountMenu(
            account,
            residents.accounts,
            object : AccountEvents {
                override fun choose(account: Account) = changeTo(account, Entrance.Accounts) {}

                override fun add() = signIn()

                override fun manage() = accounts()
            },
        ) {
            menu = ""
        }
    // What it says of the notes it can only say once they are there.
    else if (menu.isNotEmpty() && !loading)
        Options(
            menu,
            account,
            targets(),
            book,
            ::deleteLabel,
            ::save,
            ::add,
            { mutate(it, targets(), byNote) },
            { turn(it) },
            permit,
        ) { work ->
            menu = ""
            scope.launch {
                try {
                    withContext(Dispatchers.IO) {
                        account.sync()
                        work()
                    }
                    refresh()
                } catch (_: Exception) {
                    notices.show(resources.getString(R.string.conflict))
                }
            }
        }
}

/**
 * Debug and benchmark builds only: `am start --ef motionScale 10` slows every Compose animation by
 * that factor, so motion can be recorded frame by frame. The system's animator scale is read
 * unreliably by the emulator, which made recordings come out at random speeds.
 */
@OptIn(androidx.compose.ui.InternalComposeUiApi::class)
private fun FragmentActivity.slowMotionForMeasurement() {
    if (!BuildConfig.MEASURABLE) return
    val scale = intent.getFloatExtra("motionScale", 0f).takeIf { it > 0f } ?: return
    android.util.Log.i("OpenKeepMotion", "Compose motion slowed ${scale}x")
    androidx.compose.ui.platform.WindowRecomposerPolicy.setFactory { view ->
        view.createLifecycleAwareWindowRecomposer(
            object : androidx.compose.ui.MotionDurationScale {
                override val scaleFactor = scale
            }
        )
    }
}
