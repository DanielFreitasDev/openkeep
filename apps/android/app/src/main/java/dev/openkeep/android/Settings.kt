package dev.openkeep.android

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Account settings that live on the server (/api/settings) and change how the app behaves.
 * The last values read are cached on the device so the editor honours them offline.
 */
internal object NoteSettings {
    private val defaults =
        mapOf(
            "addItemsToBottom" to true,
            "moveCheckedToBottom" to true,
            "richLinkPreviews" to true,
            "sharingEnabled" to true,
        )

    fun get(c: Context, key: String): Boolean =
        Account.prefs(c).getBoolean("server_$key", defaults[key] ?: true)

    fun cache(c: Context, json: JSONObject) {
        val edit = Account.prefs(c).edit()
        for (key in defaults.keys) if (json.has(key)) edit.putBoolean("server_$key", json.optBoolean(key))
        edit.apply()
    }

    suspend fun refresh(c: Context, account: Account) =
        withContext(Dispatchers.IO) {
            runCatching { cache(c, JSONObject(account.request("GET", "/api/settings"))) }
            // The trash retention phrases Keep's delete confirmation and the trash banner.
            runCatching {
                val days = JSONObject(account.request("GET", "/api/meta")).optInt("trashRetentionDays", 7)
                Account.prefs(c).edit().putInt("trash_retention_days", days).apply()
            }
        }

    suspend fun put(c: Context, account: Account, key: String, value: Boolean): Boolean =
        withContext(Dispatchers.IO) {
            runCatching {
                    account.request("PATCH", "/api/settings", JSONObject().put(key, value))
                    Account.prefs(c).edit().putBoolean("server_$key", value).apply()
                }
                .isSuccess
        }
}

/**
 * Keep opens settings in their own activity on its static Google Material 3 palette (no
 * dynamic color), with Roboto rows and Google Sans headings. OpenKeep does the same.
 */
class SettingsActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val prefs = Account.prefs(this)
            var mode by remember { mutableIntStateOf(prefs.getInt("mode", 0)) }
            val dark = if (mode == 0) isSystemInDarkTheme() else mode == 2
            SideEffect {
                androidx.core.view.WindowCompat.getInsetsController(window, window.decorView)
                    .isAppearanceLightStatusBars = !dark
            }
            MaterialTheme(colorScheme = staticKeepColors(dark), typography = LocalDensity.current.keepTypography()) {
                SettingsScreen(mode, { mode = it; prefs.edit().putInt("mode", it).apply() }, ::finish)
            }
        }
    }
}

/** Keep's static GM3 palette (the values its settings screen draws with). */
internal fun staticKeepColors(dark: Boolean): ColorScheme =
    if (dark)
        darkColorScheme(
            primary = Color(0xffa8c7fa),
            onPrimary = Color(0xff062e6f),
            surface = Color(0xff131314),
            surfaceContainer = Color(0xff1e1f20),
            surfaceContainerHighest = Color(0xff333537),
            onSurface = Color(0xffe3e3e3),
            onSurfaceVariant = Color(0xffc4c7c5),
            outline = Color(0xff8e918f),
            outlineVariant = Color(0xff444746),
            background = Color(0xff1e1f20),
        )
    else
        lightColorScheme(
            primary = Color(0xff0b57d0),
            onPrimary = Color.White,
            surface = Color.White,
            surfaceContainer = Color(0xfff0f4f9),
            surfaceContainerHighest = Color(0xffdde3ea),
            onSurface = Color(0xff1f1f1f),
            onSurfaceVariant = Color(0xff444746),
            outline = Color(0xff747775),
            outlineVariant = Color(0xffc4c7c5),
            background = Color(0xfff0f4f9),
        )

@Composable
private fun SettingsScreen(mode: Int, theme: (Int) -> Unit, back: () -> Unit) {
    val c = androidx.compose.ui.platform.LocalContext.current
    val colors = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var account by remember { mutableStateOf<Account?>(null) }
    var revision by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) {
        account = withContext(Dispatchers.IO) { runCatching { Account.restore(c.applicationContext) }.getOrNull() }
        account?.let { NoteSettings.refresh(c, it) }
        revision++
    }
    val row = TextStyle(fontFamily = FontFamily.Default, fontSize = 16.sp, color = colors.onSurface)
    Column(
        Modifier.fillMaxSize().background(colors.surfaceContainer).safeDrawingPadding()
            .verticalScroll(rememberScrollState())
    ) {
        Row(Modifier.fillMaxWidth().height(64.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(56.dp).clickable(role = Role.Button, onClick = back), contentAlignment = Alignment.Center) {
                Icon(KeepIcons.arrowBack, stringResource(R.string.ed_back), tint = colors.onSurface)
            }
            Text(stringResource(R.string.settings), Modifier.padding(start = 4.dp),
                style = keepStyle(18f, display = true), color = colors.onSurface)
        }
        @Composable
        fun header(text: Int, top: Int) =
            Text(stringResource(text),
                Modifier.padding(start = 16.dp, end = 16.dp, top = top.dp).semantics { heading() },
                style = keepStyle(24f, 500, display = true), color = colors.onSurface)
        @Composable
        fun switch(text: Int, key: String) {
            key(revision) {
                var on by remember { mutableStateOf(NoteSettings.get(c, key)) }
                Row(
                    Modifier.fillMaxWidth().height(48.dp)
                        .toggleable(on, enabled = account != null, role = Role.Switch) { value ->
                            on = value
                            val a = account ?: return@toggleable
                            scope.launch { if (!NoteSettings.put(c, a, key, value)) on = !value }
                        }
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(stringResource(text), Modifier.weight(1f), style = row)
                    Switch(on, null, enabled = account != null)
                }
            }
        }
        header(R.string.settings_display, 0)
        switch(R.string.settings_add_bottom, "addItemsToBottom")
        switch(R.string.settings_move_checked, "moveCheckedToBottom")
        switch(R.string.settings_link_previews, "richLinkPreviews")
        var choosing by remember { mutableStateOf(false) }
        val themes = listOf(R.string.system_mode, R.string.light, R.string.dark)
        Row(
            Modifier.fillMaxWidth().height(48.dp).clickable(role = Role.Button) { choosing = true }
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.board_theme), Modifier.weight(1f), style = row)
            Text(stringResource(themes[mode]), style = row)
        }
        if (choosing)
            KeepAlertDialog(
                onDismissRequest = { choosing = false },
                title = { Text(stringResource(R.string.board_theme)) },
                text = {
                    Column {
                        themes.forEachIndexed { index, res ->
                            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
                                .selectable(mode == index, role = Role.RadioButton) { theme(index); choosing = false },
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                                RadioButton(mode == index, null)
                                Text(stringResource(res), style = row)
                            }
                        }
                    }
                },
                confirmButton = {},
            )
        header(R.string.settings_note_creation, 24)
        var quick by remember { mutableStateOf(Account.prefs(c).getBoolean("quick_text", false)) }
        Row(
            Modifier.fillMaxWidth().height(48.dp)
                .toggleable(quick, role = Role.Switch) { quick = it; Account.prefs(c).edit().putBoolean("quick_text", it).apply() }
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.quick_text), Modifier.weight(1f), style = row)
            Switch(quick, null)
        }
        Text(stringResource(R.string.quick_text_hint), Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            style = row.copy(fontSize = 14.sp, fontStyle = FontStyle.Italic, color = colors.onSurfaceVariant))
        header(R.string.settings_sharing, 24)
        switch(R.string.settings_enable_sharing, "sharingEnabled")
        Spacer(Modifier.height(24.dp))
    }
}
