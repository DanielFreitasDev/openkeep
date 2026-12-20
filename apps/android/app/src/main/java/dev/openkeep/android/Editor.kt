package dev.openkeep.android

import android.net.Uri
import android.text.Html
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

@Composable
internal fun EdAction(icon: ImageVector, label: Int, enabled: Boolean = true, action: () -> Unit) {
    IconButton(onClick = action, enabled = enabled) { Icon(icon, stringResource(label)) }
}

internal fun JSONArray?.objects() = List(this?.length() ?: 0) { this!!.getJSONObject(it) }

private val contentKeys = listOf("title", "bodyHtml", "type", "items")

private fun JSONObject.snapshot() = JSONObject(this, contentKeys.toTypedArray()).toString()

internal class Draft(initial: JSONObject) {
    var current by mutableStateOf(initial)
    val undo = mutableStateListOf<String>()
    val redo = mutableStateListOf<String>()
    var active by mutableStateOf<EditorField?>(null)
    var newItem by mutableStateOf("")
    var save: (JSONObject) -> Unit = {}

    fun update(content: Boolean = true, block: JSONObject.() -> Unit) {
        val next = JSONObject(current.toString()).apply(block)
        if (next.toString() == current.toString()) return
        if (content) {
            if (undo.size >= 60) undo.removeAt(0)
            undo.add(current.snapshot())
            redo.clear()
        }
        current = next
        save(next)
    }

    fun step(back: Boolean) {
        val target = if (back) undo else redo
        if (target.isEmpty()) return
        (if (back) redo else undo).add(current.snapshot())
        val prev = JSONObject(target.removeAt(target.lastIndex))
        update(false) { contentKeys.forEach { put(it, prev.opt(it)) } }
    }

    fun convert() {
        update {
            if (optString("type") == "list") {
                val paragraphs =
                    rows("items")
                        .sortedBy { it.optBoolean("checked") }
                        .joinToString("") {
                            it.optString("html").ifEmpty {
                                "<p>${Html.escapeHtml(it.optString("text"))}</p>"
                            }
                        }
                put("bodyHtml", optString("bodyHtml") + paragraphs)
                put("items", JSONArray())
                put("type", "text")
            } else {
                put("type", "list")
            }
        }
    }

    fun addItem(after: String? = null) {
        val id = UUID.randomUUID().toString()
        update {
            val entries = optJSONArray("items").objects().toMutableList()
            if (entries.size >= 1000) return@update
            val index = entries.indexOfFirst { it.optString("id") == after }
            entries.add(
                if (index < 0) entries.size else index + 1,
                JSONObject()
                    .put("id", id)
                    .put("text", "")
                    .put("html", "")
                    .put("indent", entries.getOrNull(index)?.optInt("indent") ?: 0)
                    .put("checked", false),
            )
            put("items", JSONArray(entries))
            newItem = id
        }
    }

    fun item(id: String, change: (MutableList<JSONObject>, Int) -> Unit) {
        update {
            val entries = optJSONArray("items").objects().toMutableList()
            val index = entries.indexOfFirst { it.optString("id") == id }
            if (index >= 0) {
                change(entries, index)
                entries.firstOrNull()?.put("indent", 0)
                put("items", JSONArray(entries))
            }
        }
    }
}

@Composable
fun Editor(
    note: JSONObject,
    account: Account,
    save: (JSONObject) -> Unit,
    close: () -> Unit,
    more: () -> Unit,
    palette: () -> Unit = more,
    reminder: () -> Unit = more,
    launch: String? = null,
) =
    key(note.getString("id")) {
        val draft = remember { Draft(note) }
        draft.save = save
        LaunchedEffect(note) {
            if (note.toString() != draft.current.toString()) {
                if (note.snapshot() != draft.current.snapshot()) {
                    draft.undo.clear()
                    draft.redo.clear()
                }
                draft.current = note
            }
        }
        val n = draft.current
        val canEdit =
            n.optString("role") != "viewer" && n.isNull("trashedAt") && !n.optBoolean("locked")
        val list = n.optString("type") == "list"
        val pinned = n.optBoolean("pinned")
        val archived = n.optBoolean("archived")
        var format by remember { mutableStateOf(false) }
        var add by remember { mutableStateOf(false) }
        val body = n.optString("bodyHtml")
        val title = n.optString("title")
        val items = n.optJSONArray("items").objects()
        val fresh = remember { title.isEmpty() && body.isEmpty() && launch == null }
        BackHandler { if (format) format = false else close() }
        Surface(color = noteColor(n), contentColor = MaterialTheme.colorScheme.onSurface) {
            Box(Modifier.fillMaxSize()) {
                Background(n)
                Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
                    Row(
                        Modifier.fillMaxWidth()
                            .background(MaterialTheme.colorScheme.surfaceContainer)
                            .padding(start = 4.dp, end = 12.dp)
                            .height(60.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        EdAction(
                            Icons.AutoMirrored.Outlined.ArrowBack,
                            R.string.ed_back,
                            action = close,
                        )
                        Text(
                            stringResource(if (list) R.string.checklist else R.string.text),
                            Modifier.weight(1f),
                            maxLines = 1,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.titleSmall,
                        )
                        EdAction(
                            if (pinned) Icons.Filled.PushPin else Icons.Outlined.PushPin,
                            if (pinned) R.string.ed_unpin else R.string.ed_pin,
                            n.isNull("trashedAt"),
                        ) {
                            draft.update(false) { put("pinned", !pinned) }
                        }
                        EdAction(
                            Icons.Outlined.AddAlert,
                            R.string.ed_reminder,
                            n.isNull("trashedAt"),
                            reminder,
                        )
                        EdAction(
                            if (archived) Icons.Outlined.Unarchive else Icons.Outlined.Archive,
                            if (archived) R.string.ed_unarchive else R.string.ed_archive,
                            n.isNull("trashedAt"),
                        ) {
                            draft.update(false) { put("archived", !archived) }
                            close()
                        }
                    }
                    HorizontalDivider()
                    Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                    ) {
                        EditorMedia(
                            n,
                            account,
                            canEdit,
                            add,
                            { add = false },
                            launch,
                            { draft.convert() },
                        ) { words ->
                            draft.update {
                                put(
                                    "bodyHtml",
                                    optString("bodyHtml") +
                                        words.lines().joinToString("") {
                                            "<p>${Html.escapeHtml(it)}</p>"
                                        },
                                )
                            }
                        }
                        val fields =
                            Modifier.padding(horizontal = 20.dp)
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                        Spacer(Modifier.height(12.dp))
                        EditField(
                            title,
                            R.string.ed_title,
                            canEdit,
                            fields,
                            false,
                            active = { draft.active = it },
                        ) { value, _ ->
                            draft.update { put("title", value) }
                        }
                        if (
                            !list || Html.fromHtml(body, Html.FROM_HTML_MODE_COMPACT).isNotBlank()
                        ) {
                            // Never flatten tables or nested Markdown structures on an unrelated
                            // edit.
                            val complex =
                                remember(body) {
                                    Regex(
                                            "<(?:table|ol|ul|hr|pre|blockquote)\\b",
                                            RegexOption.IGNORE_CASE,
                                        )
                                        .containsMatchIn(body)
                                }
                            var source by remember { mutableStateOf(false) }
                            if (complex) {
                                if (!source)
                                    Text(
                                        Html.fromHtml(body, Html.FROM_HTML_MODE_COMPACT).toString(),
                                        fields,
                                    )
                                if (canEdit)
                                    TextButton({ source = !source }) {
                                        Text(stringResource(R.string.ed_html))
                                    }
                            }
                            if (!complex || source)
                                key(complex) {
                                    EditField(
                                        body,
                                        R.string.ed_note,
                                        canEdit,
                                        fields,
                                        !complex,
                                        fresh,
                                        active = { draft.active = it },
                                    ) { value, _ ->
                                        draft.update { put("bodyHtml", value) }
                                    }
                                }
                        }
                        if (list) CheckItems(items, draft, canEdit, fresh)
                        LinkPreviews(account, n.id, body)
                        Spacer(Modifier.height(72.dp))
                    }
                    if (format && canEdit) FormattingBar(draft.active) { format = false }
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        EdAction(Icons.Outlined.AddBox, R.string.ed_add, canEdit) { add = true }
                        EdAction(
                            Icons.Outlined.Palette,
                            R.string.ed_color,
                            n.isNull("trashedAt"),
                            palette,
                        )
                        EdAction(Icons.Outlined.TextFormat, R.string.ed_format, canEdit) {
                            format = !format
                        }
                        Spacer(Modifier.weight(1f))
                        EdAction(
                            Icons.AutoMirrored.Outlined.Undo,
                            R.string.ed_undo,
                            canEdit && draft.undo.isNotEmpty(),
                        ) {
                            draft.step(true)
                        }
                        EdAction(
                            Icons.AutoMirrored.Outlined.Redo,
                            R.string.ed_redo,
                            canEdit && draft.redo.isNotEmpty(),
                        ) {
                            draft.step(false)
                        }
                        Spacer(Modifier.weight(1f))
                        EdAction(Icons.Outlined.MoreVert, R.string.ed_more, action = more)
                    }
                }
            }
        }
    }

@Composable
private fun CheckItems(items: List<JSONObject>, draft: Draft, canEdit: Boolean, fresh: Boolean) {
    var expanded by remember { mutableStateOf(true) }
    var menu by remember { mutableStateOf(false) }
    val checked = items.count { it.optBoolean("checked") }
    for (complete in listOf(false, true)) {
        if (complete) {
            if (items.size < 1000 && canEdit) {
                TextButton(
                    onClick = { draft.addItem() },
                    modifier = Modifier.padding(start = 32.dp),
                ) {
                    Icon(Icons.Outlined.Add, null)
                    Spacer(Modifier.width(12.dp))
                    Text(stringResource(R.string.ed_item))
                }
            }
            if (checked == 0) return
            HorizontalDivider()
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton({ expanded = !expanded }) {
                    Icon(
                        if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                        null,
                    )
                    Text(" $checked ${stringResource(R.string.ed_checked)}")
                }
                Box {
                    EdAction(Icons.Outlined.MoreVert, R.string.ed_more, canEdit) { menu = true }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem(
                            { Text(stringResource(R.string.ed_uncheck)) },
                            {
                                menu = false
                                draft.update {
                                    getJSONArray("items").objects().forEach {
                                        it.put("checked", false)
                                    }
                                }
                            },
                        )
                        DropdownMenuItem(
                            { Text(stringResource(R.string.ed_clear_checks)) },
                            {
                                menu = false
                                draft.update {
                                    put(
                                        "items",
                                        JSONArray(items.filterNot { it.optBoolean("checked") }),
                                    )
                                }
                            },
                        )
                    }
                }
            }
            if (!expanded) return
        }
        items.forEachIndexed { index, entry ->
            if (entry.optBoolean("checked") != complete) return@forEachIndexed
            val id = entry.getString("id")
            val indented = entry.optInt("indent") > 0
            key(id) {
                Row(
                    Modifier.padding(start = if (indented) 32.dp else 0.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    var show by remember { mutableStateOf(false) }
                    Box {
                        Box(
                            Modifier.pointerInput(id, canEdit) {
                                if (canEdit) {
                                    var distance = 0f
                                    detectVerticalDragGestures(
                                        onDragStart = { distance = 0f },
                                        onVerticalDrag = { event, delta ->
                                            event.consume()
                                            distance += delta
                                        },
                                        onDragEnd = {
                                            val shift =
                                                kotlin.math.round(distance / 48.dp.toPx()).toInt()
                                            if (shift != 0)
                                                draft.item(id) { a, i ->
                                                    val to = (i + shift).coerceIn(a.indices)
                                                    a.add(to, a.removeAt(i))
                                                }
                                        },
                                    )
                                }
                            }
                        ) {
                            EdAction(Icons.Outlined.DragIndicator, R.string.ed_move, canEdit) {
                                show = true
                            }
                        }
                        DropdownMenu(show, { show = false }) {
                            for (delta in listOf(-1, 1)) {
                                DropdownMenuItem(
                                    {
                                        Text(
                                            stringResource(
                                                if (delta < 0) R.string.ed_up else R.string.ed_down
                                            )
                                        )
                                    },
                                    {
                                        show = false
                                        draft.item(id) { a, i ->
                                            if (i + delta in a.indices)
                                                a.add(i + delta, a.removeAt(i))
                                        }
                                    },
                                    enabled = index + delta in items.indices,
                                )
                            }
                            DropdownMenuItem(
                                {
                                    Text(
                                        stringResource(
                                            if (indented) R.string.ed_outdent
                                            else R.string.ed_indent
                                        )
                                    )
                                },
                                {
                                    show = false
                                    draft.item(id) { a, i ->
                                        a[i].put("indent", if (indented) 0 else 1)
                                    }
                                },
                                enabled = index > 0,
                            )
                        }
                    }
                    val checkDescription =
                        stringResource(R.string.ed_check) + " " + entry.optString("text")
                    Checkbox(
                        complete,
                        { value ->
                            draft.item(id) { a, i ->
                                a[i].put("checked", value)
                                if (!indented)
                                    a.drop(i + 1)
                                        .takeWhile { it.optInt("indent") == 1 }
                                        .forEach { it.put("checked", value) }
                            }
                        },
                        enabled = canEdit,
                        modifier = Modifier.semantics { contentDescription = checkDescription },
                    )
                    val html = entry.optString("html")
                    val value = html.ifEmpty { Html.escapeHtml(entry.optString("text")) }
                    EditField(
                        value,
                        R.string.ed_item,
                        canEdit,
                        Modifier.weight(1f).heightIn(min = 48.dp),
                        true,
                        draft.newItem == id || fresh && index == 0 && value.isEmpty(),
                        complete,
                        active = {
                            draft.active = it
                            draft.newItem = ""
                        },
                        next = { draft.addItem(id) },
                    ) { raw, text ->
                        draft.item(id) { a, i -> a[i].put("text", text).put("html", raw) }
                    }
                    EdAction(Icons.Outlined.Close, R.string.ed_remove, canEdit) {
                        draft.item(id) { a, i -> a.removeAt(i) }
                    }
                }
            }
        }
    }
}

@Composable
private fun FormattingBar(field: EditorField?, close: () -> Unit) {
    var link by remember { mutableStateOf(false) }
    if (link) {
        var url by remember { mutableStateOf("https://") }
        AlertDialog(
            onDismissRequest = { link = false },
            title = { Text(stringResource(R.string.ed_link)) },
            text = { OutlinedTextField(url, { url = it }, singleLine = true) },
            confirmButton = {
                TextButton(
                    onClick = {
                        field?.toggle("a href=\"${Html.escapeHtml(url)}\"")
                        link = false
                    },
                    enabled =
                        Uri.parse(url).let {
                            it.scheme in setOf("http", "https") && !it.host.isNullOrEmpty()
                        },
                ) {
                    Text(stringResource(R.string.ed_add))
                }
            },
        )
    }
    Row(Modifier.horizontalScroll(rememberScrollState())) {
        val enabled = field?.rich == true
        EdAction(Icons.Outlined.Close, R.string.ed_close, action = close)
        for (tag in listOf("h1", "h2", "p")) {
            TextButton({ field?.toggle(tag) }, enabled = enabled) { Text(tag.uppercase()) }
        }
        EdAction(Icons.Outlined.FormatBold, R.string.ed_bold, enabled) { field?.toggle("strong") }
        EdAction(Icons.Outlined.FormatItalic, R.string.ed_italic, enabled) { field?.toggle("em") }
        EdAction(Icons.Outlined.FormatUnderlined, R.string.ed_underline, enabled) {
            field?.toggle("u")
        }
        EdAction(
            Icons.Outlined.Link,
            R.string.ed_link,
            enabled && field?.hint != stringResource(R.string.ed_item),
        ) {
            link = true
        }
        EdAction(Icons.Outlined.FormatClear, R.string.ed_clear, enabled) { field?.toggle("") }
    }
}
