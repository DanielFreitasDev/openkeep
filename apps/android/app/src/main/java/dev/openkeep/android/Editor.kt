package dev.openkeep.android

import androidx.compose.runtime.derivedStateOf
import kotlinx.coroutines.launch
import androidx.compose.ui.composed
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.layout.layout
import androidx.compose.animation.core.LinearEasing
import androidx.compose.runtime.mutableStateListOf
import android.net.Uri
import android.text.Html
import android.text.SpannableStringBuilder
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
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

private val complexBody = Regex("<(?:table|ol|ul|hr|pre|blockquote)\\b", RegexOption.IGNORE_CASE)
private val incompatibleItemMarkup = Regex("<(?:a|code|s|h[3-6])\\b", RegexOption.IGNORE_CASE)

private fun listEntry(line: SpannableStringBuilder, indent: Int = 0) =
    obj(
        "id" to UUID.randomUUID().toString(),
        "text" to line.toString(),
        "html" to if (line.isEmpty()) "" else encodeBody(line),
        "indent" to indent,
        "checked" to false,
    )

private fun JSONObject.entryHtml() =
    optString("html").ifEmpty { "<p>${Html.escapeHtml(optString("text"))}</p>" }

internal class Draft(initial: JSONObject) {
    var current by mutableStateOf(initial)
    val undo = mutableStateListOf<String>()
    val redo = mutableStateListOf<String>()
    var active by mutableStateOf<EditorField?>(null)
    var newItem by mutableStateOf("")
    var save: (JSONObject) -> Unit = {}

    // A newly inserted row has a temporary UUID until the first acknowledgement.
    // Keep its view key stable so the IME stays attached across that transition.
    private val viewKeys = mutableMapOf<String, String>()

    fun viewKey(id: String) = viewKeys[id] ?: id

    fun accept(note: JSONObject, resolved: (String) -> String) {
        if (note === current || note.toString() == current.toString()) return
        val before = current.rows("items")
        val after = note.rows("items")
        val ids = after.map { it.id }.toSet()
        for (entry in before) {
            if (entry.id in ids) continue
            val canonical = resolved(entry.id)
            if (canonical in ids) viewKeys[canonical] = viewKey(entry.id)
        }
        val changed =
            current.optString("title") != note.optString("title") ||
                current.optString("bodyHtml") != note.optString("bodyHtml") ||
                current.optString("type") != note.optString("type") ||
                before.size != after.size ||
                before.indices.any { i ->
                    val old = before[i]
                    val next = after[i]
                    viewKey(old.id) != viewKey(next.id) ||
                        old.optBoolean("checked") != next.optBoolean("checked") ||
                        old.optInt("indent") != next.optInt("indent") ||
                        old.optString("text") != next.optString("text") ||
                        old.entryHtml() != next.entryHtml()
                }
        if (changed) {
            undo.clear()
            redo.clear()
        }
        current = note
    }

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

    fun convert(keepChecked: Boolean = true, keepText: Boolean = false): Boolean {
        val body = current.optString("bodyHtml")
        if (current.optString("type") == "list") {
            val paragraphs =
                current
                    .rows("items")
                    .filter {
                        (keepChecked || !it.optBoolean("checked")) &&
                            it.optString("text").isNotEmpty()
                    }
                    .sortedBy { it.optBoolean("checked") }
                    .joinToString("") { it.entryHtml() }
            val combined = body + paragraphs
            if (combined.length > 100000 || decodeBody(combined).length > 19999) return false
            update {
                put("bodyHtml", combined)
                put("items", JSONArray())
                put("type", "text")
            }
        } else {
            val entries = JSONArray()
            // A Web-only block or link cannot round-trip through the item schema. Keep
            // that body intact above the new list, just like the explicit mixed mode.
            val mixed =
                keepText ||
                    complexBody.containsMatchIn(body) ||
                    incompatibleItemMarkup.containsMatchIn(body)
            if (!mixed) {
                val text = decodeBody(body)
                var start = 0
                for (end in 0..text.length) {
                    if (end < text.length && text[end] != '\n') continue
                    val line = SpannableStringBuilder(text, start, end)
                    if (line.isNotBlank()) {
                        if (line.length > 1000 || entries.length() >= 1000) return false
                        val entry = listEntry(line)
                        if (entry.optString("html").length > 32000) return false
                        entries.put(entry)
                    }
                    start = end + 1
                }
            }
            if (entries.length() == 0) {
                val first = listEntry(SpannableStringBuilder())
                entries.put(first)
                newItem = first.id
            }
            update {
                if (!mixed) put("bodyHtml", "")
                put("type", "list")
                put("items", entries)
            }
        }
        return true
    }

    /** The account's "Add new items to bottom" setting. */
    var addToBottom = true

    fun addItem(after: String? = null, selection: IntRange? = null) {
        update {
            val entries = rows("items").toMutableList()
            if (entries.size >= 1000) return@update
            val index = entries.indexOfFirst { it.id == after }
            val prior = entries.getOrNull(index)
            val tail = SpannableStringBuilder()
            if (prior != null && selection != null) {
                val line = decodeBody(prior.entryHtml())
                val cursor = selection.first.coerceIn(0, line.length)
                val end = selection.last.coerceIn(cursor, line.length)
                tail.append(line, end, line.length)
                line.delete(cursor, line.length)
                prior.put("text", line.toString()).put("html", encodeBody(line))
            }
            val entry = listEntry(tail, prior?.optInt("indent") ?: 0)
            entries.add(if (index >= 0) index + 1 else if (addToBottom) entries.size else 0, entry)
            put("items", JSONArray(entries))
            newItem = entry.id
        }
    }

    fun moveItem(id: String, shift: Int, indent: Int? = null) {
        item(id) { entries, index ->
            val entry = entries[index]
            val visible =
                entries.indices.filter {
                    entries[it].optBoolean("checked") == entry.optBoolean("checked")
                }
            val destination = visible[(visible.indexOf(index) + shift).coerceIn(visible.indices)]
            entries.add(destination, entries.removeAt(index))
            if (indent != null) entry.put("indent", indent)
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Editor(
    note: JSONObject,
    account: Account,
    save: (JSONObject) -> Unit,
    close: () -> Unit,
    more: () -> Unit,
    palette: () -> Unit = more,
    reminder: () -> Unit = more,
    launch: String? = null,
    labels: List<JSONObject> = emptyList(),
    openMenu: (String) -> Unit = { more() },
    mutate: (String) -> Unit = {},
    notices: Notices = remember { Notices() },
    /** The note before the action being announced; its buttons change after the snackbar is up. */
    before: JSONObject? = null,
) =
    key(note.getString("id")) {
        val draft = remember { Draft(note) }
        draft.save = save
        LaunchedEffect(note) {
            val prefs =
                account.context.getSharedPreferences(
                    account.key,
                    android.content.Context.MODE_PRIVATE,
                )
            draft.accept(note) { prefs.getString(it, it)!! }
        }
        val n = draft.current
        val available = (before ?: n).isNull("trashedAt")
        val canEdit = n.optString("role") != "viewer" && available && !n.optBoolean("locked")
        val list = n.optString("type") == "list"
        val pinned = (before ?: n).optBoolean("pinned")
        val archived = (before ?: n).optBoolean("archived")
        var format by remember { mutableStateOf(false) }
        var add by remember { mutableStateOf(false) }
        val body = n.optString("bodyHtml")
        val title = n.optString("title")
        val items = n.optJSONArray("items").objects()
        val fresh = remember {
            title.isEmpty() &&
                body.isEmpty() &&
                items.isEmpty() &&
                launch == null &&
                !note.has("createdAt")
        }
        val context = LocalContext.current
        var confirmConversion by remember { mutableStateOf(false) }
        fun convert(keepChecked: Boolean = true, keepText: Boolean = false) {
            confirmConversion = false
            if (canEdit && !draft.convert(keepChecked, keepText))
                Toast.makeText(context, R.string.ed_limit, Toast.LENGTH_SHORT).show()
        }
        fun toggleList() {
            if (list && items.any { it.optBoolean("checked") }) confirmConversion = true
            else convert()
        }
        if (confirmConversion) {
            KeepAlertDialog(
                onDismissRequest = { confirmConversion = false },
                title = { Text(stringResource(R.string.ed_delete_checked)) },
                confirmButton = {
                    DialogButton({ convert(keepChecked = false) }) {
                        Text(stringResource(R.string.delete))
                    }
                },
                dismissButton = {
                    DialogButton({ convert() }) { Text(stringResource(R.string.ed_keep)) }
                },
            )
        }
        LaunchedEffect(Unit) { if (fresh && list && canEdit) draft.addItem() }
        BackHandler(enabled = format) { format = false }
        val scroll = rememberScrollState()
        val lifted by remember { derivedStateOf { scroll.value > 0 } }
        val barColor by
            animateColorAsState(
                if (lifted) MaterialTheme.colorScheme.surfaceContainerHighest
                else Color.Transparent,
                label = "Editor app bar",
            )
        CompositionLocalProvider(LocalToolColor provides editorButtonColor(n)) {
            Surface(
                color = noteColor(n),
                contentColor = MaterialTheme.colorScheme.onSurface,
            ) {
                Box(Modifier.fillMaxSize()) {
                    Background(n)
                    // Keep's editor takes the keyboard's final height at once; it does not follow
                    // the keyboard as it slides.
                    val keyboard = WindowInsets.imeAnimationTarget
                    Column(Modifier.fillMaxSize().windowInsetsPadding(keyboard)) {
                        Row(
                            Modifier.fillMaxWidth()
                                .background(barColor)
                                .windowInsetsPadding(
                                    WindowInsets.safeDrawing.only(
                                        WindowInsetsSides.Top + WindowInsetsSides.Horizontal
                                    )
                                )
                                .height(64.dp)
                                .padding(start = 4.dp, end = 20.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            EdAction(KeepIcons.arrowBack, R.string.a11y_navigate_up, action = close)
                            Spacer(Modifier.weight(1f))
                            // A note in the trash has no buttons up here.
                            if (available) {
                                HeaderAction(
                                    if (pinned) KeepIcons.pinned else KeepIcons.pin,
                                    if (pinned) R.string.ed_unpin else R.string.ed_pin,
                                ) {
                                    if (archived && !pinned) mutate("pin")
                                    else draft.update(false) { put("pinned", !pinned) }
                                }
                                // Keep's current header holds the collaborator action; the reminder
                                // moved to the more menu (both layouts captured on 2026-12-22).
                                val sharing = NoteSettings.get(LocalContext.current, "sharingEnabled")
                                if (sharing && !n.optBoolean("locked"))
                                    HeaderAction(KeepIcons.personAdd, R.string.ed_collaborator) {
                                        openMenu("collab")
                                    }
                                else HeaderAction(KeepIcons.addAlert, R.string.ed_reminder, reminder)
                                HeaderAction(
                                    if (archived) KeepIcons.unarchive else KeepIcons.archive,
                                    if (archived) R.string.ed_unarchive else R.string.ed_archive,
                                ) {
                                    mutate("archive")
                                }
                            }
                        }
                        Column(
                            Modifier.weight(1f)
                                .fillMaxWidth()
                                .windowInsetsPadding(
                                    WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
                                )
                                .verticalScroll(scroll)
                        ) {
                            EditorMedia(
                                n,
                                account,
                                canEdit,
                                add,
                                { add = false },
                                launch,
                                ::toggleList,
                                { convert(keepText = true) },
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
                            Row(
                                Modifier.fillMaxWidth()
                                    .padding(start = 20.dp, end = 6.dp, top = 12.dp)
                            ) {
                                EditField(
                                    title,
                                    R.string.ed_title,
                                    canEdit,
                                    Modifier.weight(1f).heightIn(min = 69.33.dp),
                                    false,
                                    active = { draft.active = it },
                                    released = { if (draft.active === it) draft.active = null },
                                ) { value, _ ->
                                    draft.update { put("title", value) }
                                }
                                if (list && canEdit) {
                                    Spacer(Modifier.width(10.dp))
                                    ListOptions(draft, ::toggleList)
                                }
                            }
                            if (
                                !list ||
                                    Html.fromHtml(body, Html.FROM_HTML_MODE_COMPACT).isNotBlank()
                            ) {
                                // Never flatten tables or nested Markdown structures on an
                                // unrelated
                                // edit.
                                val complex = remember(body) { complexBody.containsMatchIn(body) }
                                var source by remember { mutableStateOf(false) }
                                if (complex) {
                                    if (!source)
                                        Text(
                                            Html.fromHtml(body, Html.FROM_HTML_MODE_COMPACT)
                                                .toString(),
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
                                            released = {
                                                if (draft.active === it) draft.active = null
                                            },
                                        ) { value, _ ->
                                            draft.update { put("bodyHtml", value) }
                                        }
                                    }
                            }
                            if (list) CheckItems(items, draft, canEdit)
                            EditorMetadata(n, labels, account.user, available, openMenu)
                            if (NoteSettings.get(LocalContext.current, "richLinkPreviews"))
                                LinkPreviews(account, n.id, body)
                            Spacer(Modifier.height(72.dp))
                        }
                        Row(
                            Modifier.fillMaxWidth()
                                .windowInsetsPadding(
                                    WindowInsets.systemBars.union(WindowInsets.displayCutout).only(
                                        WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom
                                    )
                                )
                                .height(72.dp)
                                .padding(horizontal = 16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (format && canEdit) {
                                FormattingBar(draft.active) { format = false }
                            } else {
                                ToolAction(KeepIcons.addBox, R.string.ed_add, canEdit) {
                                    add = true
                                }
                                ToolAction(KeepIcons.palette, R.string.ed_color, available, action = palette)
                                ToolAction(
                                    KeepIcons.textFormat,
                                    if (format) R.string.a11y_hide_formatting else R.string.a11y_show_formatting,
                                    canEdit && draft.active?.rich == true,
                                ) {
                                    format = true
                                }
                                Spacer(Modifier.weight(1f))
                                // The reference shows undo and redo only once the note was edited.
                                if (draft.undo.isNotEmpty() || draft.redo.isNotEmpty()) {
                                    ToolAction(
                                        KeepIcons.undo,
                                        R.string.ed_undo,
                                        canEdit && draft.undo.isNotEmpty(),
                                    ) {
                                        draft.step(true)
                                    }
                                    ToolAction(
                                        KeepIcons.redo,
                                        R.string.ed_redo,
                                        canEdit && draft.redo.isNotEmpty(),
                                    ) {
                                        draft.step(false)
                                    }
                                }
                                ToolAction(KeepIcons.moreVert, R.string.a11y_action, true, ToolShape.More, action = more)
                            }
                        }
                    }
                    NoticeHost(notices, 72.dp, Modifier.windowInsetsPadding(keyboard), inEditor = true)
                }
            }
        }
    }

private val LocalToolColor = compositionLocalOf { Color.Unspecified }

@Composable
private fun editorButtonColor(note: JSONObject): Color {
    val scheme = MaterialTheme.colorScheme
    val night = scheme.surface.luminance() < .5f
    // Keep tints the buttons for its own background illustrations; OpenKeep draws its own line
    // art over the note's color, so the buttons follow the color.
    val key = note.optString("color")
    fun pair(light: Long, dark: Long) = Color(if (night) dark else light)
    return when (key) {
        "coral" -> pair(0xfffda49c, 0xff8f4a54)
        "peach" -> pair(0xffffb693, 0xff8f4c37)
        "sand" -> pair(0xffeee58c, 0xff683d00)
        "mint" -> pair(0xffc4efac, 0xff006656)
        "sage" -> pair(0xff83d5c5, 0xff004f50)
        "fog" -> pair(0xffe0f4ff, 0xff004d61)
        "storm" -> pair(0xffbee9ff, 0xff004b6f)
        "dusk" -> pair(0xfff4d8ff, 0xff583a6f)
        "blossom" -> pair(0xffffede8, 0xff8b4b66)
        "clay" -> pair(0xffdfdacc, 0xff6e5d40)
        "chalk" -> pair(0xffd7dadf, 0xff3e4758)
        "groceries" -> pair(0xffeae0b9, 0xff425f91)
        "food" -> pair(0xffffede7, 0xff4b636b)
        "music" -> pair(0xffcee3f1, 0xff4a6366)
        "recipes" -> pair(0xfffed4c0, 0xff914b47)
        "notes" -> pair(0xfffce186, 0xff304578)
        "places" -> pair(0xffffede5, 0xff713344)
        "travel" -> pair(0xffc1e8ff, 0xff3b608f)
        "video" -> pair(0xffffddba, 0xff525a92)
        "celebration" -> pair(0xfffda49c, 0xff473f77)
        else -> if (night) scheme.surfaceContainerHigh else scheme.surfaceContainer
    }
}

/** Tonal button shapes measured on the reference editor (inside a 48 dp touch target). */
internal enum class ToolShape { Header, Round, More }

@Composable
private fun HeaderAction(icon: ImageVector, label: Int, action: () -> Unit) {
    ToolButton(true, ToolShape.Header, action) { Icon(icon, stringResource(label)) }
}

@Composable
private fun ToolAction(
    icon: ImageVector,
    label: Int,
    enabled: Boolean,
    shape: ToolShape = ToolShape.Round,
    action: () -> Unit,
) {
    ToolButton(enabled, shape, action) { Icon(icon, stringResource(label)) }
}

@Composable
private fun ToolAction(icon: Int, label: Int, enabled: Boolean, action: () -> Unit) {
    ToolButton(enabled, ToolShape.Round, action) { Icon(painterResource(icon), stringResource(label)) }
}

@Composable
private fun ToolButton(
    enabled: Boolean,
    shape: ToolShape,
    action: () -> Unit,
    icon: @Composable () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val outline =
        when (shape) {
            ToolShape.Header -> RoundedCornerShape(12.dp)
            else -> CircleShape
        }
    val press = remember { MutableInteractionSource() }
    Box(
        Modifier.size(48.dp)
            .clickable(
                enabled = enabled,
                role = androidx.compose.ui.semantics.Role.Button,
                interactionSource = press,
                indication = null,
                onClick = action,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier.size(if (shape == ToolShape.More) 32.dp else 40.dp, 40.dp)
                .clip(outline)
                .background(LocalToolColor.current)
                .indication(press, ripple()),
            contentAlignment = Alignment.Center,
        ) {
            CompositionLocalProvider(
                LocalContentColor provides
                    if (enabled) colors.onSurfaceVariant else colors.onSurfaceVariant.copy(alpha = .38f)
            ) {
                icon()
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EditorMetadata(
    note: JSONObject,
    labels: List<JSONObject>,
    user: String,
    enabled: Boolean,
    menu: (String) -> Unit,
) {
    val reminder = note.optJSONObject("reminder")?.optString("remindAt")
    val members = note.rows("collaborators").filter { it.optString("userId") != user }
    val tags = note.ids()
    if (reminder == null && tags.isEmpty() && members.isEmpty()) return
    val colored = note.optString("color", "default") != "default"
    FlowRow(
        modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (!reminder.isNullOrEmpty()) {
            val due =
                runCatching {
                        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
                            .withZone(ZoneId.systemDefault())
                            .format(Instant.parse(reminder))
                    }
                    .getOrDefault(reminder)
            EditorChip(due, enabled, colored, KeepIcons.alarm) { menu("reminder") }
        }
        labels
            .filter { it.id in tags }
            .forEach { label ->
                EditorChip(label.getString("name"), enabled, colored) { menu("labels") }
            }
        for (person in members) {
            val name = person.optString("name").ifBlank { person.optString("email") }
            FilledTonalIconButton(
                { menu("collab") },
                enabled = enabled,
                modifier = Modifier.semantics { contentDescription = name },
            ) {
                Text(name.take(1).uppercase())
            }
        }
    }
}

@Composable
private fun ListOptions(draft: Draft, convert: () -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val checked = draft.current.rows("items").any { it.optBoolean("checked") }
    Box {
        IconButton({ menu = true }) {
            Icon(
                Icons.Outlined.MoreVert,
                stringResource(R.string.ed_list_options),
                tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = .54f),
            )
        }
        DropdownMenu(menu, { menu = false }) {
            DropdownMenuItem(
                { Text(stringResource(R.string.ed_hide_checks)) },
                {
                    menu = false
                    convert()
                },
            )
            DropdownMenuItem(
                { Text(stringResource(R.string.ed_uncheck)) },
                {
                    menu = false
                    draft.update { rows("items").forEach { it.put("checked", false) } }
                },
                enabled = checked,
            )
            DropdownMenuItem(
                { Text(stringResource(R.string.ed_clear_checks)) },
                {
                    menu = false
                    draft.update {
                        val remaining = rows("items").filterNot { it.optBoolean("checked") }
                        remaining.firstOrNull()?.put("indent", 0)
                        put("items", JSONArray(remaining))
                    }
                },
                enabled = checked,
            )
        }
    }
}

@Composable
private fun CheckItems(items: List<JSONObject>, draft: Draft, canEdit: Boolean) {
    var expanded by remember { mutableStateOf(true) }
    val context = LocalContext.current
    draft.addToBottom = NoteSettings.get(context, "addItemsToBottom")
    // "Move checked items to bottom" off: checked items stay in place and there is no section.
    val moveChecked = NoteSettings.get(context, "moveCheckedToBottom")
    val checked = items.count { it.optBoolean("checked") }
    val tint = MaterialTheme.colorScheme.onSurfaceVariant
    val haptic = LocalHapticFeedback.current
    val direction = if (LocalLayoutDirection.current == LayoutDirection.Rtl) -1 else 1
    // Items on their way to the other section, still drawn where they were (see LeavingItem).
    val leaving = remember { mutableStateListOf<LeavingItem>() }
    // Keep's rows glide to their new places when an item is checked, added or removed.
    val mover = Modifier.keepPlacement()
    Column(Modifier.fillMaxWidth()) {
    @Composable
    fun footer() {
        if (items.size < 1000 && canEdit) {
            Row(
                mover.fillMaxWidth()
                    .clickable { draft.addItem() }
                    .padding(start = 46.dp, end = 20.dp)
                    .heightIn(min = 48.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(KeepIcons.add, null, Modifier.padding(12.dp), tint)
                // Keep's labels start 15 px (5.71 dp) after the icon's 48 dp box.
                Text(
                    stringResource(R.string.ed_item),
                    Modifier.padding(start = 5.71.dp, end = 6.dp),
                    color = tint,
                    style = KeepType.editorBody,
                )
            }
        }
    }
    // New items at the top put the "List item" row there too.
    if (!draft.addToBottom) footer()
    for (complete in if (moveChecked) listOf(false, true) else listOf(false)) {
        if (complete) {
            if (draft.addToBottom) footer()
            if (checked == 0) return@Column
            Row(
                mover.fillMaxWidth()
                    .clickable { expanded = !expanded }
                    .padding(horizontal = 6.dp)
                    .heightIn(min = 48.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    if (expanded) KeepIcons.expandMore else KeepIcons.expandLess,
                    null,
                    Modifier.padding(12.dp),
                    tint,
                )
                Text(
                    pluralStringResource(R.plurals.ed_checked_count, checked, checked),
                    Modifier.padding(start = 5.71.dp, end = 20.dp),
                    color = tint,
                    style = KeepType.editorBody,
                )
            }
            if (!expanded) return@Column
        }
        val visible = if (moveChecked) items.filter { it.optBoolean("checked") == complete } else items
        val rows: List<Pair<JSONObject, LeavingItem?>> = visible.map<JSONObject, Pair<JSONObject, LeavingItem?>> { it to null }.toMutableList().also { list ->
            leaving.filter { it.fromChecked == complete }.forEach { g ->
                list.add(g.index.coerceIn(0, list.size), g.entry to g)
            }
        }
        rows.forEachIndexed { index, (entry, ghost) ->
            val id = entry.getString("id")
            val indented = entry.optInt("indent") > 0
            val done = entry.optBoolean("checked")
            val viewKey = draft.viewKey(id)
            val live = ghost == null
            key(if (live) viewKey else "leaving-$viewKey") {
                var drag by remember { mutableStateOf(Offset.Zero) }
                val leave = remember { Animatable(0f) }
                // Only the collapse changes layout; the fade is drawn, so the row is measured once.
                val collapsed by remember { derivedStateOf { leave.value >= LeavingItem.COLLAPSE_MS } }
                if (ghost != null) LaunchedEffect(Unit) {
                    leave.animateTo(LeavingItem.GONE_MS, tween(LeavingItem.GONE_MS.toInt(), easing = LinearEasing))
                    leaving.remove(ghost)
                }
                Row(
                    (if (live) mover else Modifier.leavingRow({ collapsed }) { leave.value })
                        .padding(start = if (indented) 44.dp else 6.dp, end = 6.dp)
                        .zIndex(if (drag == Offset.Zero) 0f else 1f)
                        .graphicsLayer {
                            translationX = drag.x
                            translationY = drag.y
                            shadowElevation = if (drag == Offset.Zero) 0f else 2.dp.toPx()
                        }
                        .background(
                            if (drag == Offset.Zero) Color.Transparent else noteColor(draft.current)
                        ),
                    verticalAlignment = Alignment.Top,
                ) {
                    var show by remember { mutableStateOf(false) }
                    Box(Modifier.width(40.dp).wrapContentWidth(Alignment.Start, unbounded = true)) {
                        Box(
                            Modifier.pointerInput(id, canEdit, direction, live) {
                                if (canEdit && live) {
                                    detectDragGestures(
                                        onDragStart = {
                                            drag = Offset.Zero
                                            haptic.performHapticFeedback(
                                                HapticFeedbackType.LongPress
                                            )
                                        },
                                        onDrag = { event, delta ->
                                            event.consume()
                                            drag += delta
                                        },
                                        onDragCancel = { drag = Offset.Zero },
                                        onDragEnd = {
                                            val shift =
                                                kotlin.math.round(drag.y / 48.dp.toPx()).toInt()
                                            val indent =
                                                when {
                                                    drag.x * direction >= 30.dp.toPx() -> 1
                                                    drag.x * direction <= -30.dp.toPx() -> 0
                                                    else -> null
                                                }
                                            drag = Offset.Zero
                                            if (shift != 0 || indent != null)
                                                draft.moveItem(id, shift, indent)
                                        },
                                    )
                                }
                            }
                        ) {
                            // Checked rows have no handle on the reference.
                            if (!done)
                                IconButton({ show = true }, enabled = canEdit) {
                                    Icon(KeepIcons.dragIndicator, stringResource(R.string.ed_move), tint = tint)
                                }
                            else Spacer(Modifier.size(48.dp))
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
                                        draft.moveItem(id, delta)
                                    },
                                    enabled = index + delta in visible.indices,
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
                        stringResource(
                            if (done) R.string.ed_uncheck_item else R.string.ed_check
                        ) + " " + entry.optString("text")
                    Checkbox(
                        checked = if (live) done else !done,
                        onCheckedChange = { value ->
                            if (!live) return@Checkbox
                            // The row stays behind, checked, while the rest moves (Keep's motion).
                            if (moveChecked) leaving.add(LeavingItem(JSONObject(entry.toString()), done, index))
                            draft.item(id) { a, i ->
                                a[i].put("checked", value)
                                if (!indented)
                                    a.drop(i + 1)
                                        .takeWhile { it.optInt("indent") == 1 }
                                        .forEach { it.put("checked", value) }
                            }
                        },
                        enabled = canEdit,
                        colors =
                            CheckboxDefaults.colors(
                                checkedColor = tint.copy(alpha = .38f),
                                uncheckedColor = tint,
                                checkmarkColor = noteColor(draft.current),
                            ),
                        modifier = Modifier.semantics { contentDescription = checkDescription },
                    )
                    EditField(
                        entry.entryHtml(),
                        R.string.ed_item,
                        canEdit,
                        Modifier.weight(1f).align(Alignment.CenterVertically).heightIn(min = 48.dp),
                        true,
                        live && draft.newItem == id,
                        done,
                        active = {
                            if (!live) return@EditField
                            it.tag = viewKey
                            draft.active = it
                            draft.newItem = ""
                        },
                        released = { if (live && draft.active === it) draft.active = null },
                        next = { selection -> if (live) draft.addItem(id, selection) },
                    ) { raw, text ->
                        if (live) draft.item(id) { a, i -> a[i].put("text", text).put("html", raw) }
                    }
                    if (live && canEdit && draft.active?.tag == viewKey) {
                        EdAction(Icons.Outlined.Close, R.string.ed_remove) {
                            draft.active = null
                            draft.item(id) { a, i -> a.removeAt(i) }
                        }
                    } else Spacer(Modifier.width(48.dp))
                }
            }
        }
    }
    if (!moveChecked && draft.addToBottom) footer()
    }
}

/**
 * An item that just changed section. Keep (5.26, measured at 10x) leaves it drawn where it
 * was, its box already toggled but its text still in the old style: it keeps its height for [COLLAPSE_MS] (so the new row in the other section appears one
 * row lower), then takes no space while the rows below glide over it, and fades out from
 * [FADE_MS] to [GONE_MS].
 */
private class LeavingItem(val entry: JSONObject, val fromChecked: Boolean, val index: Int) {
    companion object {
        const val COLLAPSE_MS = 35f
        const val FADE_MS = 250f
        const val GONE_MS = 300f
    }
}

/** Draws a [LeavingItem] row under the others, untouchable, and collapses then fades it. */
private fun Modifier.leavingRow(collapsed: () -> Boolean, elapsed: () -> Float) =
    zIndex(-1f)
        .layout { measurable, constraints ->
            val placeable = measurable.measure(constraints)
            val height = if (collapsed()) 0 else placeable.height
            layout(placeable.width, height) { placeable.place(0, 0) }
        }
        .graphicsLayer {
            alpha = ((LeavingItem.GONE_MS - elapsed()) / (LeavingItem.GONE_MS - LeavingItem.FADE_MS)).coerceIn(0f, 1f)
        }
        .clearAndSetSemantics {}
        .pointerInput(Unit) {
            awaitPointerEventScope {
                while (true) awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() }
            }
        }

/**
 * Keep's checklist rows move with Android's decelerate curve, 35 ms late, over 640 ms (fitted to
 * its rows at 10x). When the row lands somewhere else in its column it is drawn at its old place
 * and slides to the new one; only the drawing moves, so layout and touch follow at once.
 */
private fun Modifier.keepPlacement(): Modifier = composed {
    val scope = rememberCoroutineScope()
    val shift = remember { Animatable(0f) }
    var placed by remember { mutableStateOf<Float?>(null) }
    onPlaced { coordinates ->
        val y = coordinates.positionInParent().y
        val before = placed
        placed = y
        if (before != null && before != y) {
            val from = before - y + shift.value
            scope.launch {
                shift.snapTo(from)
                shift.animateTo(0f, tween(640, delayMillis = 35, easing = { 1f - (1f - it) * (1f - it) }))
            }
        }
    }.graphicsLayer { translationY = shift.value }
}

@Composable
private fun RowScope.FormattingBar(field: EditorField?, close: () -> Unit) {
    var link by remember { mutableStateOf(false) }
    if (link) {
        var url by remember { mutableStateOf("https://") }
        KeepAlertDialog(
            onDismissRequest = { link = false },
            title = { Text(stringResource(R.string.ed_link)) },
            text = { OutlinedTextField(url, { url = it }, singleLine = true) },
            confirmButton = {
                DialogButton(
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
    // Measured on the reference: 28 dp glyphs in 48 dp slots, the active heading on a
    // surfaceContainer rounded square, hairline dividers after Normal and before the close.
    val styles = field?.activeStyles.orEmpty()
    val enabled = field?.rich == true
    val colors = MaterialTheme.colorScheme
    val ink = colors.onSurfaceVariant
    val hairline = with(androidx.compose.ui.platform.LocalDensity.current) { 1.dp.roundToPx().toDp() }
    Row(
        Modifier.weight(1f).horizontalScroll(rememberScrollState()),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        @Composable
        fun mark(tag: String, icon: ImageVector, label: String) {
            val active = if (tag == "p") styles.none { it.startsWith("h") } else tag in styles
            Box(
                Modifier.size(48.dp)
                    .semantics { selected = active }
                    .clickable(enabled = enabled, role = androidx.compose.ui.semantics.Role.Button) {
                        field?.toggle(tag)
                    },
                contentAlignment = Alignment.Center,
            ) {
                if (active)
                    Box(Modifier.size(40.dp, 44.dp).clip(RoundedCornerShape(12.dp)).background(colors.surfaceContainer))
                Icon(icon, label, Modifier.size(28.dp),
                    tint = if (enabled) ink else ink.copy(alpha = .38f))
            }
        }
        mark("h1", KeepIcons.formatH1Large, "H1")
        mark("h2", KeepIcons.formatH2Large, "H2")
        mark("p", KeepIcons.matchCase, stringResource(R.string.ed_normal))
        VerticalDivider(Modifier.padding(horizontal = 2.dp).height(32.dp), hairline, colors.outlineVariant)
        mark("strong", KeepIcons.formatBoldSym, stringResource(R.string.ed_bold))
        mark("em", KeepIcons.formatItalicSym, stringResource(R.string.ed_italic))
        mark("u", KeepIcons.formatUnderlinedSym, stringResource(R.string.ed_underline))
        mark("", KeepIcons.formatClearSym, stringResource(R.string.ed_clear))
        if (field?.hint != stringResource(R.string.ed_item))
            EdAction(KeepIcons.link, R.string.ed_link, enabled) { link = true }
    }
    VerticalDivider(Modifier.height(32.dp), hairline, colors.outlineVariant)
    IconButton(close) { Icon(KeepIcons.close, stringResource(R.string.ed_hide_formatting), tint = ink) }
}

/** The reference's metadata chip: 32 dp tall, 8 dp corners, 16 dp padding, 14 sp label. */
@Composable
private fun EditorChip(
    text: String,
    enabled: Boolean,
    colored: Boolean,
    icon: ImageVector? = null,
    click: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    // As on the board: highest container on a default note, a white veil on a colored one.
    val fill =
        when {
            !colored -> colors.surfaceContainerHighest
            colors.surface.luminance() < .5f -> Color.White.copy(alpha = .145f)
            else -> Color.White.copy(alpha = .58f)
        }
    Box(
        Modifier.heightIn(min = 48.dp)
            .clickable(enabled = enabled, role = androidx.compose.ui.semantics.Role.Button,
                onClick = click),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier.height(32.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(fill)
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (icon != null) Icon(icon, null, Modifier.size(18.dp), tint = colors.onSurfaceVariant)
            Text(text, style = keepStyle(14f), color = colors.onSurface, maxLines = 1)
        }
    }
}
