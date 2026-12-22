package dev.openkeep.android

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * Keep's "Edit labels" screen: a full-screen list on surface with a "Create new label" field
 * and one row per label, newest first; a row's pencil turns it into a field with delete and
 * done. Changes go to the server at once; [close] refreshes the board.
 */
@Composable
internal fun LabelEditor(account: Account, initial: List<JSONObject>, close: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var labels by remember {
        mutableStateOf(initial.sortedByDescending { it.optString("createdAt") }.ifEmpty { initial })
    }
    var editing by remember { mutableStateOf<String?>(null) }
    var deleting by remember { mutableStateOf<JSONObject?>(null) }
    var failed by remember { mutableStateOf(false) }
    fun run(work: () -> Unit, after: () -> Unit = {}) {
        scope.launch {
            failed = !withContext(Dispatchers.IO) { runCatching(work).isSuccess }
            if (!failed) after()
        }
    }
    Dialog(close, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(
            Modifier.fillMaxSize().background(colors.surface).safeDrawingPadding()
                .verticalScroll(rememberScrollState())
        ) {
            Row(Modifier.fillMaxWidth().height(64.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(56.dp).clickable(role = Role.Button, onClick = close), contentAlignment = Alignment.Center) {
                    Icon(KeepIcons.arrowBack, stringResource(R.string.ed_back), tint = colors.onSurfaceVariant)
                }
                Text(stringResource(R.string.edit_labels_title), Modifier.padding(start = 4.dp),
                    style = keepStyle(17.5f, display = true), color = colors.onSurface)
            }
            var fresh by remember { mutableStateOf("") }
            var focused by remember { mutableStateOf(false) }
            fun create() {
                val name = fresh.trim()
                if (name.isEmpty() || labels.any { it.optString("name").equals(name, true) }) return
                run({ labels = listOf(JSONObject(account.request("POST", "/api/labels", obj("name" to name)))) + labels },
                    { fresh = "" })
            }
            LabelRow(
                if (focused) KeepIcons.close else KeepIcons.add,
                stringResource(if (focused) R.string.cancel else R.string.new_label),
                { fresh = "" },
                if (focused && fresh.isNotBlank()) KeepIcons.check else null,
                stringResource(R.string.ed_done),
                ::create,
            ) {
                LabelField(fresh, { fresh = it }, stringResource(R.string.new_label),
                    Modifier.onFocusChanged { focused = it.isFocused }, ::create)
            }
            labels.forEach { label ->
                val id = label.optString("id")
                var name by remember(id) { mutableStateOf(label.optString("name")) }
                val active = editing == id
                fun save() {
                    val value = name.trim()
                    if (value.isEmpty() || value == label.optString("name")) { editing = null; return }
                    run({ account.request("PATCH", "/api/labels/$id", obj("name" to value)) },
                        { labels = labels.map { if (it.optString("id") == id) JSONObject(it.toString()).put("name", value) else it }; editing = null })
                }
                LabelRow(
                    if (active) KeepIcons.delete else KeepIcons.label,
                    stringResource(if (active) R.string.delete_label_action else R.string.labels),
                    if (active) ({ deleting = label }) else null,
                    if (active) KeepIcons.check else KeepIcons.edit,
                    stringResource(if (active) R.string.ed_done else R.string.edit_label),
                    { if (active) save() else editing = id },
                ) {
                    LabelField(name, { name = it }, "", Modifier.onFocusChanged { if (it.isFocused) editing = id }, ::save)
                }
            }
            if (failed) Text(stringResource(R.string.ed_error), Modifier.padding(16.dp), color = colors.error)
        }
    }
    deleting?.let { label ->
        KeepAlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(stringResource(R.string.delete_label)) },
            text = { Text(stringResource(R.string.delete_label_message)) },
            confirmButton = {
                DialogButton({
                    val id = label.optString("id")
                    deleting = null
                    run({ account.request("DELETE", "/api/labels/$id") },
                        { labels = labels.filterNot { it.optString("id") == id }; editing = null })
                }) { Text(stringResource(R.string.delete)) }
            },
            dismissButton = { DialogButton({ deleting = null }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}

/** A 56 dp row: a 48 dp leading action at 4 dp, the field at 60 dp, a 48 dp trailing action. */
@Composable
private fun LabelRow(
    lead: ImageVector,
    leadLabel: String,
    leadClick: (() -> Unit)?,
    trail: ImageVector?,
    trailLabel: String,
    trailClick: () -> Unit,
    field: @Composable RowScope.() -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(48.dp).then(if (leadClick != null) Modifier.clickable(role = Role.Button, onClick = leadClick) else Modifier),
            contentAlignment = Alignment.Center) {
            Icon(lead, leadLabel, tint = colors.onSurfaceVariant)
        }
        Spacer(Modifier.width(8.dp))
        field()
        Box(Modifier.size(48.dp).then(if (trail != null) Modifier.clickable(role = Role.Button, onClick = trailClick) else Modifier),
            contentAlignment = Alignment.Center) {
            if (trail != null) Icon(trail, trailLabel, tint = colors.onSurfaceVariant)
        }
    }
}

@Composable
private fun RowScope.LabelField(
    value: String,
    change: (String) -> Unit,
    hint: String,
    modifier: Modifier,
    done: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    BasicTextField(
        value, { change(it.take(50)) },
        modifier.weight(1f),
        singleLine = true,
        textStyle = keepStyle(16f).copy(color = colors.onSurface),
        cursorBrush = SolidColor(colors.primary),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { done() }),
        decorationBox = { inner ->
            Box {
                if (value.isEmpty()) Text(hint, style = keepStyle(16f), color = colors.onSurfaceVariant.copy(alpha = .6f))
                inner()
            }
        },
    )
}


/**
 * Keep's label picker for notes: a full-screen field "Enter label name" that filters the
 * labels (alphabetical, a checkbox on the right) and offers to create a missing one.
 */
@Composable
internal fun NoteLabelPicker(
    account: Account,
    labels: List<JSONObject>,
    notes: List<JSONObject>,
    save: (JSONObject) -> Unit,
    close: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    var all by remember { mutableStateOf(labels.sortedBy { it.optString("name").lowercase() }) }
    var chosen by remember { mutableStateOf(all.map { it.optString("id") }.filter { id -> notes.all { id in it.ids() } }.toSet()) }
    var query by remember { mutableStateOf("") }
    fun apply(id: String, on: Boolean) {
        chosen = if (on) chosen + id else chosen - id
        notes.forEach {
            val ids = if (on) it.ids() + id else it.ids() - id
            save(it.cloneNote().put("labelIds", JSONArray(ids.distinct())))
        }
    }
    Dialog(close, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Column(Modifier.fillMaxSize().background(colors.surface).safeDrawingPadding().verticalScroll(rememberScrollState())) {
            Row(Modifier.fillMaxWidth().height(64.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(56.dp).clickable(role = Role.Button, onClick = close), contentAlignment = Alignment.Center) {
                    Icon(KeepIcons.arrowBack, stringResource(R.string.ed_back), tint = colors.onSurfaceVariant)
                }
                Spacer(Modifier.width(4.dp))
                LabelField(query, { query = it }, stringResource(R.string.enter_label_name), Modifier, {})
                Spacer(Modifier.width(16.dp))
            }
            val text = query.trim()
            val shown = all.filter { text.isEmpty() || it.optString("name").contains(text, true) }
            if (text.isNotEmpty() && all.none { it.optString("name").equals(text, true) })
                Row(
                    Modifier.fillMaxWidth().height(56.dp).clickable(role = Role.Button) {
                        scope.launch {
                            val created = withContext(Dispatchers.IO) {
                                runCatching { JSONObject(account.request("POST", "/api/labels", obj("name" to text))) }.getOrNull()
                            } ?: return@launch
                            all = (all + created).sortedBy { it.optString("name").lowercase() }
                            query = ""
                            apply(created.optString("id"), true)
                        }
                    }.padding(horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) { Icon(KeepIcons.add, null, tint = colors.onSurfaceVariant) }
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.create_label_named, text), style = keepStyle(16f), color = colors.onSurface)
                }
            shown.forEach { label ->
                val id = label.optString("id")
                val on = id in chosen
                Row(
                    Modifier.fillMaxWidth().height(56.dp)
                        .toggleable(on, role = Role.Checkbox) { apply(id, it) }
                        .padding(horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) { Icon(KeepIcons.label, null, tint = colors.onSurfaceVariant) }
                    Spacer(Modifier.width(8.dp))
                    Text(label.optString("name"), Modifier.weight(1f), style = keepStyle(16f), color = colors.onSurface)
                    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                        Checkbox(on, null, colors = CheckboxDefaults.colors(uncheckedColor = colors.onSurfaceVariant))
                    }
                }
            }
        }
    }
}
