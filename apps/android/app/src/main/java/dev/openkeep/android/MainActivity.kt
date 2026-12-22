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
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.platform.LocalContext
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
            val typography = remember(ready) { keepTypography() }
            MaterialTheme(colorScheme = scheme, typography = typography, motionScheme = MotionScheme.expressive()) {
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
                            Things.load(assets.open("things-lexicon.json").bufferedReader().readText())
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

@OptIn(androidx.compose.animation.ExperimentalSharedTransitionApi::class)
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
    val messages = remember { SnackbarHostState() }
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
    fun close() {
        opened = null
        launch = null
        menu = ""
        selected = emptySet()
    }
    fun create(n: JSONObject, kind: String? = null) {
        save(n)
        opened = n.id
        launch = kind
    }
    fun mutate(action: String, old: List<JSONObject> = targets) {
        old.forEach { item ->
            val n = item.cloneNote()
            when (action) {
                "pin" -> {
                    val pin = !old.all { it.optBoolean("pinned") }
                    n.put("pinned", pin)
                    if (pin) n.put("archived", false)
                }
                "archive" -> n.put("archived", !item.optBoolean("archived")).put("pinned", false)
                "trash" -> n.put("trashedAt", Instant.now().toString()).put("pinned", false)
                "restore" -> n.put("trashedAt", JSONObject.NULL)
                "purge" -> n.put("purge", true)
                "accept" -> n.put("pendingShareAt", JSONObject.NULL)
            }
            save(n)
        }
        close()
        if (action == "trash" || action == "archive")
            scope.launch {
                val result =
                    messages.showSnackbar(
                        resources.getString(
                            if (action == "trash") R.string.removed
                            else if (old.all { it.optBoolean("archived") }) R.string.unarchived
                            else R.string.archived
                        ),
                        resources.getString(R.string.ed_undo),
                        duration = SnackbarDuration.Long,
                    )
                if (result == SnackbarResult.ActionPerformed)
                    old.forEach { prior ->
                        notes
                            .find { it.id == prior.id }
                            ?.cloneNote()
                            ?.let {
                                val field = if (action == "trash") "trashedAt" else "archived"
                                save(
                                    it.put(field, prior.opt(field) ?: JSONObject.NULL)
                                        .put("pinned", prior.optBoolean("pinned"))
                                )
                            }
                    }
            }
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
    val boardState = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    Box(Modifier.fillMaxSize()) {
        // Keep grows the card into the editor and back: a shared-bounds container transform.
        androidx.compose.animation.SharedTransitionLayout(Modifier.fillMaxSize()) {
            androidx.compose.animation.AnimatedContent(
                targetState = current?.id,
                transitionSpec = {
                    (androidx.compose.animation.EnterTransition.None togetherWith
                        androidx.compose.animation.ExitTransition.KeepUntilTransitionsFinished)
                        .apply { targetContentZIndex = if (targetState != null) 1f else -1f }
                },
                label = "Note",
            ) { id ->
                val shown = notes.find { it.id == id } ?: current?.takeIf { it.id == id }
                CompositionLocalProvider(
                    LocalNoteMotion provides NoteMotion(this@SharedTransitionLayout, this, current != null)
                ) {
                        if (shown != null) NoteScrim()
                        if (shown != null)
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
                    )
                else
                    boardState.SaveableStateProvider("board") {
                        Board(
                            account,
                            notes.filterNot { it.optBoolean("purge") },
                            labels,
                            selected,
                            { selected = it },
                            { opened = it },
                            ::create,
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
                        )
                    }
                }
            }
        }
        SnackbarHost(messages, Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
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
                    messages.showSnackbar(resources.getString(R.string.conflict))
                }
            }
        }
}

/**
 * Debug and benchmark builds only: `am start --ef motionScale 10` slows every Compose animation by that factor,
 * so motion can be recorded frame by frame. The system's animator scale is read unreliably by the
 * emulator, which made recordings come out at random speeds.
 */
@OptIn(androidx.compose.ui.InternalComposeUiApi::class)
private fun ComponentActivity.slowMotionForMeasurement() {
    if (!BuildConfig.MEASURABLE) return
    val scale = intent.getFloatExtra("motionScale", 0f).takeIf { it > 0f } ?: return
    android.util.Log.i("OpenKeepMotion", "Compose motion slowed ${scale}x")
    androidx.compose.ui.platform.WindowRecomposerPolicy.setFactory { view ->
        view.createLifecycleAwareWindowRecomposer(object : androidx.compose.ui.MotionDurationScale {
            override val scaleFactor = scale
        })
    }
}
