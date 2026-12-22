package dev.openkeep.android

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.createLifecycleAwareWindowRecomposer
import androidx.compose.ui.res.*
import androidx.compose.ui.unit.dp
import androidx.core.text.htmlEncode
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.io.File
import java.time.Instant
import kotlinx.coroutines.*
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        slowMotionForMeasurement()
        setContent {
            val prefs = Account.prefs(this)
            var mode by remember { mutableIntStateOf(prefs.getInt("mode", 0)) }
            // The theme may change in SettingsActivity; read it again when coming back.
            androidx.lifecycle.compose.LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
                mode = prefs.getInt("mode", 0)
            }
            val dark = if (mode == 0) isSystemInDarkTheme() else mode == 2
            val scheme = openKeepColors(dark)
            SideEffect {
                androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
                    .isAppearanceLightStatusBars = !dark
            }
            var ready by remember { mutableStateOf(false) }
            val density = LocalDensity.current
            val typography = remember(ready, density) { density.keepTypography() }
            MaterialTheme(
                colorScheme = scheme,
                typography = typography,
                motionScheme = MotionScheme.expressive(),
            ) {
                var account by remember { mutableStateOf<Account?>(null) }
                var accounts by remember { mutableStateOf(false) }
                var adding by rememberSaveable { mutableStateOf(false) }
                var requestHandled by rememberSaveable { mutableStateOf(false) }
                val scope = rememberCoroutineScope()
                fun complete(next: Account?) {
                    account = next
                    accounts = false
                    adding = false
                }
                LaunchedEffect(Unit) {
                    withContext(Dispatchers.IO) {
                        withTimeoutOrNull(1500) {
                            runInterruptible { KeepFonts.load(applicationContext) }
                        }
                        runCatching {
                            Things.load(
                                assets.open("things-lexicon.json").bufferedReader().readText()
                            )
                        }
                    }
                    account =
                        withContext(Dispatchers.IO) {
                            runCatching { Account.restore(applicationContext) }.getOrNull()
                        }
                    ready = true
                    account?.let { NoteSettings.refresh(applicationContext, it) }
                    withContext(Dispatchers.IO) { runCatching { shortcuts(applicationContext) } }
                }
                Surface(Modifier.fillMaxSize()) {
                    val current = account
                    if (!ready)
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator()
                        }
                    else if (adding || current == null)
                        Login(
                            cancel = if (current != null) ({ adding = false }) else null,
                            done = ::complete,
                        )
                    else if (accounts)
                        Accounts(
                            current,
                            { accounts = false },
                            {
                                adding = true
                                accounts = false
                            },
                            ::complete,
                        )
                    else
                        key(current.key) {
                            Workspace(
                                current,
                                if (requestHandled) Intent() else intent,
                                mode,
                                {
                                    mode = it
                                    prefs.edit().putInt("mode", it).apply()
                                },
                                { requestHandled = true },
                                { accounts = true },
                            ) {
                                scope.launch {
                                    val next = withContext(Dispatchers.IO) { current.signOut() }
                                    complete(next)
                                }
                            }
                        }
                }
            }
        }
    }
}

@Composable
private fun Workspace(
    account: Account,
    intent: Intent,
    mode: Int,
    theme: (Int) -> Unit,
    markHandled: () -> Unit,
    accounts: () -> Unit,
    logout: () -> Unit,
) {
    val c = LocalContext.current
    val resources = androidx.compose.ui.platform.LocalResources.current
    val scope = rememberCoroutineScope()
    val lifecycle = LocalLifecycleOwner.current
    var notes by remember { mutableStateOf(emptyList<JSONObject>()) }
    var labels by remember { mutableStateOf(emptyList<JSONObject>()) }
    var selected by remember { mutableStateOf(setOf<String>()) }
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    var launch by rememberSaveable { mutableStateOf<String?>(null) }
    /** Whether the next note on stage was opened from the board, which animates it. */
    var animated by remember { mutableStateOf(false) }
    /** A note being created. As in Keep, the board shows it once the editor covers the board. */
    var arriving by remember { mutableStateOf<String?>(null) }
    /** Notes an action just changed, as the screen still shows them until its snackbar is up. */
    var held by remember { mutableStateOf(emptyMap<String, JSONObject>()) }
    /** What to do once the closing note is back in its card. */
    var farewell by remember { mutableStateOf<(() -> Unit)?>(null) }
    var menu by remember { mutableStateOf("") }
    var conflict by remember { mutableStateOf<ChecklistConflict?>(null) }
    var reviewing by remember { mutableStateOf(false) }
    var status by remember { mutableIntStateOf(0) }
    var revision by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    DisposableEffect(account) {
        val listener =
            android.content.SharedPreferences.OnSharedPreferenceChangeListener { _, k ->
                if (k == "active" && Account.active(c) != null && Account.active(c) != account.key)
                    (c as? android.app.Activity)?.finish()
            }
        val prefs = Account.prefs(c)
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    val notices = remember { Notices() }
    val current = notes.find { it.id == opened }
    val targets = if (current != null) listOf(current) else notes.filter { it.id in selected }
    suspend fun reload() {
        val start = revision
        val (fresh, tags) =
            withContext(Dispatchers.IO) {
                account.db.notes().filterNot { it.optBoolean("purge") } to account.db.labels()
            }
        if (revision == start) notes = fresh
        labels = tags
    }
    suspend fun refresh() {
        if (busy) return
        busy = true
        try {
            account.sync()
            conflict = null
            status = 0
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            conflict = e as? ChecklistConflict
            status =
                when (e) {
                    is ChecklistConflict -> R.string.review_list
                    is ApiFailure -> if (e.status == 401) R.string.expired else R.string.conflict
                    is java.io.IOException -> R.string.offline
                    else -> R.string.conflict
                }
        } finally {
            try {
                reload()
            } finally {
                busy = false
            }
        }
    }
    fun save(n: JSONObject) {
        account.db.save(n)
        account.updateAlarm(n)
        notes = listOf(n) + notes.filterNot { it.id == n.id }
        revision++
    }
    fun discard(n: JSONObject) {
        scope.launch {
            val uploading =
                withContext(Dispatchers.IO) {
                    account.db.uploads().any { it.optString("note") == n.id }
                }
            if (uploading) return@launch
            save(n.cloneNote().put("purge", true).put("discard", true))
            notices.show(resources.getString(R.string.empty_note_discarded))
        }
    }
    fun close() {
        val left = notes.find { it.id == opened }
        if (
            farewell == null &&
                left != null &&
                left.isNull("trashedAt") &&
                left.optString("role") == "owner" &&
                left.isBlankNote()
        )
            farewell = { discard(left) }
        opened = null
        launch = null
        menu = ""
        selected = emptySet()
    }
    fun create(n: JSONObject, kind: String? = null) {
        arriving = n.id
        save(n)
        opened = n.id
        launch = kind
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
                val n = notes.find { it.id == prior.id }?.cloneNote() ?: return@forEach
                n.put("archived", prior.optBoolean("archived"))
                n.put("pinned", prior.optBoolean("pinned"))
                n.put("trashedAt", prior.opt("trashedAt") ?: JSONObject.NULL)
                save(n)
            }
        }
    }
    fun mutate(action: String, old: List<JSONObject> = targets) {
        if (old.any { it.id in held }) return
        val archive = !old.all { it.optBoolean("archived") }
        val editing = current != null
        val unarchiving =
            action == "pin" && old.any { it.optBoolean("archived") && !it.optBoolean("pinned") }
        // Keep announces these first and lets the change show only once the snackbar has faded in.
        // It is saved right away all the same, in case the app never gets that far.
        val waiting = action == "archive" || action == "trash" || action == "restore"
        // Trashing or archiving the open note closes it into its card before that. Taking it out
        // of the archive or the trash leaves it open, with the snackbar inside the editor.
        val leaving = editing && (action == "trash" || action == "archive" && archive)
        val staying = editing && !leaving && (waiting || action == "pin")
        if (waiting) held = held + old.associateBy { it.id }
        old.forEach { item ->
            val n = item.cloneNote()
            when (action) {
                "pin" -> {
                    val pin = !old.all { it.optBoolean("pinned") }
                    n.put("pinned", pin)
                    if (pin) n.put("archived", false)
                }
                "archive" -> n.put("archived", archive).put("pinned", false)
                "trash" -> n.put("trashedAt", Instant.now().toString()).put("pinned", false)
                "restore" -> n.put("trashedAt", JSONObject.NULL)
                "purge" -> n.put("purge", true)
                "accept" -> n.put("pendingShareAt", JSONObject.NULL)
            }
            save(n)
        }
        menu = ""
        val told = { announce(action, old, staying) { held = held - old.map { it.id }.toSet() } }
        if (leaving) farewell = told
        if (!staying) close()
        if (waiting && !leaving || unarchiving) told()
    }
    LaunchedEffect(revision) {
        if (revision > 0) {
            schedule(c)
            delay(950)
            withContext(Dispatchers.IO) { NotesWidget.refresh(c) }
            refresh()
        }
    }
    LaunchedEffect(lifecycle) {
        lifecycle.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            if (Account.active(c) != account.key) {
                (c as? android.app.Activity)?.finish()
                return@repeatOnLifecycle
            }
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
                delay(if (status == 0 && !account.usesBrowser) 60000 else 15000)
            }
        }
    }
    var widget by rememberSaveable { mutableIntStateOf(-1) }
    LaunchedEffect(Unit) {
        markHandled()
        when (intent.action) {
            "dev.openkeep.WIDGET" -> widget = intent.getIntExtra("widget", -1)
            Intent.ACTION_SEND -> {
                val n =
                    newNote().put("title", intent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty())
                val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty()
                n.put("bodyHtml", "<p>" + text.htmlEncode().replace("\n", "<br>") + "</p>")
                create(n)
                @Suppress("DEPRECATION")
                val uri = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
                if (uri?.scheme == "content" && intent.type?.startsWith("image/") == true) {
                    try {
                        withContext(Dispatchers.IO) {
                            val tmp = File.createTempFile("share", ".img", c.cacheDir)
                            try {
                                requireNotNull(c.contentResolver.openInputStream(uri)).use { input
                                    ->
                                    tmp.outputStream().use { input.copyTo(it) }
                                }
                                account.attach(n.id, tmp, "attachments", intent.type!!)
                            } finally {
                                tmp.delete()
                            }
                        }
                        revision++
                    } catch (_: Exception) {
                        status = R.string.conflict
                    }
                }
            }
            Intent.ACTION_VIEW -> opened = intent.data?.lastPathSegment
            "dev.openkeep.NEW" -> {
                val kind = intent.getStringExtra("kind")
                create(newNote(kind == "list"), kind.takeUnless { it == "text" || it == "list" })
            }
        }
    }
    val stage = remember { NoteStage() }
    val target = current?.id
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    val view = androidx.compose.ui.platform.LocalView.current
    LaunchedEffect(target) {
        if (target != null) notices.leaveBoard()
        when {
            target == null -> {
                arriving = null
                // Keep puts the keyboard away as the note starts to close.
                c.getSystemService(android.view.inputmethod.InputMethodManager::class.java)
                    .hideSoftInputFromWindow(view.windowToken, 0)
                (c as? android.app.Activity)?.currentFocus?.clearFocus()
                focus.clearFocus(force = true)
                try {
                    stage.close()
                } finally {
                    farewell?.invoke()
                    farewell = null
                }
            }
            // Keep animates notes opened from its board; links, shares and restores just appear.
            animated -> stage.open(target, new = arriving == target)
            else -> stage.present(target)
        }
        animated = false
        arriving = null
    }
    val board =
        notes.filterNot { it.optBoolean("purge") || it.id == arriving }.map { held[it.id] ?: it }
    Box(Modifier.fillMaxSize().noteStage(stage)) {
        CompositionLocalProvider(LocalNoteStage provides stage) {
            Box(Modifier.fillMaxSize().behindNote(stage)) {
                Board(
                    account,
                    board,
                    labels,
                    selected,
                    { selected = it },
                    {
                        if (!stage.closing) {
                            animated = true
                            opened = it
                        }
                    },
                    { note, kind ->
                        if (!stage.closing) {
                            animated = true
                            create(note, kind)
                        }
                    },
                    ::save,
                    { mutate(it) },
                    { menu = it },
                    busy,
                    status,
                    {
                        if (status == R.string.expired) accounts()
                        else if (conflict != null) reviewing = true else scope.launch { refresh() }
                    },
                    swipeArchive = { mutate("archive", listOf(it)) },
                    notices = notices,
                )
            }
            val shown = notes.find { it.id == stage.shown }
            if (shown != null)
                NoteOverlay(stage, noteColor(shown), ::close) {
                    Editor(
                        shown,
                        account,
                        ::save,
                        ::close,
                        { menu = "noteMore" },
                        { menu = "palette" },
                        { menu = "reminder" },
                        launch,
                        labels = labels,
                        openMenu = { menu = it },
                        mutate = { mutate(it) },
                        notices = notices,
                        before = held[shown.id],
                    )
                }
        }
    }
    val problem = conflict
    if (reviewing && problem != null) {
        KeepAlertDialog(
            onDismissRequest = { reviewing = false },
            title = { Text(stringResource(R.string.review_list)) },
            text = {
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(stringResource(R.string.keep_both_hint))
                    for ((label, note) in
                        listOf(
                            R.string.on_device to problem.change.local,
                            R.string.on_server to problem.remote,
                        )) {
                        Text(stringResource(label), style = MaterialTheme.typography.titleMedium)
                        Text(note.optString("title"))
                        for (item in note.rows("items")) {
                            Text(
                                (if (item.optBoolean("checked")) "☑ " else "☐ ") +
                                    item.optString("text")
                            )
                        }
                    }
                }
            },
            confirmButton = {
                DialogButton(
                    enabled = !busy,
                    onClick = {
                        reviewing = false
                        scope.launch {
                            busy = true
                            try {
                                account.keepBoth(problem)
                                conflict = null
                                reload()
                            } catch (e: java.io.IOException) {
                                status = R.string.conflict
                            } finally {
                                busy = false
                            }
                            refresh()
                        }
                    },
                ) {
                    Text(stringResource(R.string.keep_both))
                }
            },
            dismissButton = {
                DialogButton({ reviewing = false }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
    if (widget != -1) {
        fun pick(target: String?) {
            Account.prefs(c).edit().putString("widget-$widget", target).apply()
            NotesWidget.refresh(c)
            widget = -1
        }
        KeepAlertDialog(
            onDismissRequest = { widget = -1 },
            title = { Text(stringResource(R.string.notes)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    notes
                        .filter { !it.optBoolean("locked") && it.isNull("trashedAt") }
                        .forEach { note ->
                            Text(
                                note
                                    .optString("title")
                                    .ifBlank { note.plain().take(60) }
                                    .ifBlank { resources.getString(R.string.untitled) },
                                Modifier.fillMaxWidth()
                                    .clickable { pick(account.key + "/" + note.id) }
                                    .padding(14.dp),
                            )
                        }
                }
            },
            confirmButton = { DialogButton({ pick(null) }) { Text(stringResource(R.string.grid)) } },
        )
    }
    if (menu == "accounts")
        LaunchedEffect(Unit) {
            menu = ""
            accounts()
        }
    else if (menu.isNotEmpty())
        Options(
            menu,
            account,
            targets,
            labels,
            mode,
            theme,
            logout,
            ::save,
            { mutate(it) },
            { menu = it },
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
private fun ComponentActivity.slowMotionForMeasurement() {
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
