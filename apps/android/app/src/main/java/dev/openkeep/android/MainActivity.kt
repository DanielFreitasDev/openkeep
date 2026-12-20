package dev.openkeep.android

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.*
import androidx.compose.ui.text.input.*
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
        setContent {
            val prefs = Account.prefs(this)
            var mode by remember { mutableIntStateOf(prefs.getInt("mode", 0)) }
            val dark = if (mode == 0) isSystemInDarkTheme() else mode == 2
            val scheme =
                if (dark)
                    darkColorScheme(
                        surface = Color(0xff131314),
                        background = Color(0xff131314),
                        onSurface = Color(0xffe3e3e3),
                        primaryContainer = Color(0xff0842a0),
                        surfaceContainer = Color(0xff282a2c),
                    )
                else
                    lightColorScheme(
                        surface = Color.White,
                        background = Color.White,
                        onSurface = Color(0xff1f1f1f),
                        primaryContainer = Color(0xffd3e3fd),
                        surfaceContainer = Color(0xfff0f4f9),
                    )
            SideEffect {
                androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
                    .isAppearanceLightStatusBars = !dark
            }
            MaterialTheme(colorScheme = scheme) {
                var account by remember { mutableStateOf<Account?>(null) }
                var ready by remember { mutableStateOf(false) }
                LaunchedEffect(Unit) {
                    account =
                        withContext(Dispatchers.IO) {
                            runCatching { Account.restore(applicationContext) }.getOrNull()
                        }
                    ready = true
                    withContext(Dispatchers.IO) { runCatching { shortcuts(applicationContext) } }
                }
                Surface(Modifier.fillMaxSize()) {
                    val current = account
                    if (!ready)
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator()
                        }
                    else if (current == null) Login { account = it }
                    else
                        key(current.key) {
                            Workspace(
                                current,
                                intent,
                                mode,
                                {
                                    mode = it
                                    prefs.edit().putInt("mode", it).apply()
                                },
                            ) {
                                current.logout()
                                account = null
                            }
                        }
                }
            }
        }
    }
}

@Composable
private fun Login(done: (Account) -> Unit) {
    val c = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs = Account.prefs(c)
    var url by rememberSaveable { mutableStateOf(prefs.getString("url", "")!!) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize()
            .safeDrawingPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        Image(painterResource(R.drawable.bulb), null, Modifier.size(88.dp))
        Text("OpenKeep", style = MaterialTheme.typography.headlineLarge)
        OutlinedTextField(
            url,
            { url = it },
            label = { Text(stringResource(R.string.url)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
        )
        OutlinedTextField(
            email,
            { email = it },
            label = { Text(stringResource(R.string.email)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        )
        OutlinedTextField(
            password,
            { password = it },
            label = { Text(stringResource(R.string.password)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            visualTransformation = PasswordVisualTransformation(),
        )
        if (error) Text(stringResource(R.string.failure), color = MaterialTheme.colorScheme.error)
        if (busy) CircularProgressIndicator()
        else
            Button(
                onClick = {
                    busy = true
                    scope.launch {
                        try {
                            val result =
                                withContext(Dispatchers.IO) {
                                    Account.signIn(c, url, email, password)
                                }
                            prefs.edit().putString("url", result.url).apply()
                            done(result)
                        } catch (e: Exception) {
                            error = true
                        } finally {
                            busy = false
                        }
                    }
                },
                enabled = email.isNotBlank() && password.isNotEmpty(),
            ) {
                Text(stringResource(R.string.login))
            }
    }
}

@Composable
private fun Workspace(
    account: Account,
    intent: Intent,
    mode: Int,
    theme: (Int) -> Unit,
    logout: () -> Unit,
) {
    val c = LocalContext.current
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
    fun mutate(action: String) {
        val old = targets
        old.forEach { item ->
            val n = item.cloneNote()
            when (action) {
                "pin" -> n.put("pinned", !old.all { it.optBoolean("pinned") })
                "archive" -> n.put("archived", !item.optBoolean("archived"))
                "trash" -> n.put("trashedAt", Instant.now().toString())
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
                        c.getString(if (action == "trash") R.string.removed else R.string.archived),
                        c.getString(R.string.ed_undo),
                    )
                if (result == SnackbarResult.ActionPerformed)
                    old.forEach { prior ->
                        notes
                            .find { it.id == prior.id }
                            ?.cloneNote()
                            ?.let {
                                val field = if (action == "trash") "trashedAt" else "archived"
                                save(it.put(field, prior.opt(field) ?: JSONObject.NULL))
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
                delay(if (status == 0) 60000 else 15000)
            }
        }
    }
    var widget by rememberSaveable { mutableIntStateOf(-1) }
    var handled by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(intent) {
        if (handled) return@LaunchedEffect
        handled = true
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
            "dev.openkeep.NEW" ->
                create(
                    newNote(intent.getStringExtra("kind") == "list"),
                    intent.getStringExtra("kind"),
                )
        }
    }
    Box(Modifier.fillMaxSize()) {
        if (current != null)
            Editor(
                current,
                account,
                ::save,
                ::close,
                { menu = "more" },
                { menu = "palette" },
                { menu = "reminder" },
                launch,
            )
        else
            Board(
                account,
                notes.filterNot { it.optBoolean("purge") },
                labels,
                selected,
                { selected = it },
                { opened = it },
                ::create,
                ::save,
                ::mutate,
                { menu = it },
                busy,
                status,
                { if (conflict != null) reviewing = true else scope.launch { refresh() } },
            )
        SnackbarHost(messages, Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
    }
    val problem = conflict
    if (reviewing && problem != null) {
        AlertDialog(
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
                TextButton(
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
                TextButton({ reviewing = false }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
    if (widget != -1) {
        fun pick(target: String?) {
            Account.prefs(c).edit().putString("widget-$widget", target).apply()
            NotesWidget.refresh(c)
            widget = -1
        }
        AlertDialog(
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
                                    .ifBlank { c.getString(R.string.untitled) },
                                Modifier.fillMaxWidth()
                                    .clickable { pick(account.key + "/" + note.id) }
                                    .padding(14.dp),
                            )
                        }
                }
            },
            confirmButton = { TextButton({ pick(null) }) { Text(stringResource(R.string.grid)) } },
        )
    }
    if (menu.isNotEmpty())
        Options(
            menu,
            account,
            targets,
            labels,
            mode,
            theme,
            logout,
            ::save,
            ::mutate,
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
                    messages.showSnackbar(c.getString(R.string.conflict))
                }
            }
        }
}
