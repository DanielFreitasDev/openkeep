package dev.openkeep.android

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.dp
import org.json.JSONObject

private data class NoteType(val name: Int, val icon: ImageVector)

/** Keep's Things tiles, in Keep's order (alphabetical by id). */
private val thingNames = linkedMapOf(
    "BOOKS" to (R.string.thing_books to KeepIcons.book),
    "FOOD" to (R.string.thing_food to KeepIcons.restaurant),
    "MOVIES" to (R.string.thing_movies to KeepIcons.theaters),
    "MUSIC" to (R.string.thing_music to KeepIcons.headset),
    "PLACES" to (R.string.thing_places to KeepIcons.locationOn),
    "TRAVEL" to (R.string.thing_travel to KeepIcons.flight),
    "TV" to (R.string.thing_tv to KeepIcons.tv),
)

private val categories = linkedMapOf(
    "is:reminder" to NoteType(R.string.reminders, KeepIcons.notifications),
    "is:list" to NoteType(R.string.search_lists, KeepIcons.checkBox),
    "has:image" to NoteType(R.string.search_images, KeepIcons.image),
    "has:audio" to NoteType(R.string.search_audio, KeepIcons.audio),
    "has:drawing" to NoteType(R.string.search_drawings, KeepIcons.brush),
    "has:link" to NoteType(R.string.search_links, KeepIcons.link),
    "is:shared" to NoteType(R.string.shared, KeepIcons.group),
)

internal fun JSONObject.hasFilter(filter: String): Boolean {
    val value = filter.substringAfter(':')
    return when {
        filter == "is:reminder" -> !isNull("reminder")
        filter == "is:list" -> optString("type") == "list"
        filter == "has:link" -> optBoolean("hasLinks")
        filter == "is:shared" -> rows("collaborators").size > 1
        filter.startsWith("color:") -> optString("color") == value
        filter.startsWith("has:") -> rows("attachments").any { it.optString("kind") == value }
        filter.startsWith("label:") -> value in ids()
        filter.startsWith("person:") -> rows("collaborators").any { it.optString("email") == value }
        filter.startsWith("thing:") -> value in Things.classify(this)
        else -> false
    }
}

internal fun JSONObject.matchesQuery(query: String, labels: Map<String, String>): Boolean {
    if (query.isBlank()) return true
    val text = buildString {
        appendLine(optString("title"))
        appendLine(plain())
        ids().forEach { appendLine(labels[it].orEmpty()) }
        rows("items").forEach { appendLine(it.optString("text")) }
        rows("attachments").forEach { appendLine(it.optString("text", "")) }
    }
    return query.trim().split(" ").all {
        if (it in categories || it.startsWith("color:") || it.startsWith("has:") || it.startsWith("thing:")) hasFilter(it)
        else text.contains(it, ignoreCase = true)
    }
}

@Composable
internal fun SearchHeader(
    query: String, change: (String) -> Unit,
    filter:String, clearFilter: () -> Unit,
    labels: Map<String,String>, back: () -> Unit,
) {
    val theme = MaterialTheme.colorScheme
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = remember { FocusRequester() }
    val hint = stringResource(R.string.search)
    // The reference: a 64 dp bar on the page color, a 56 dp back button, 16 sp query text
    // and a hairline divider under it.
    Column(Modifier.fillMaxWidth().background(theme.surfaceContainer)) {
        Row(Modifier.fillMaxWidth().height(64.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(56.dp, 64.dp).clickable(role = Role.Button, onClick = back),
                contentAlignment = Alignment.Center) {
                Icon(KeepIcons.arrowBack, stringResource(R.string.a11y_navigate_up), tint = theme.onSurfaceVariant)
            }
            BasicTextField(
                query, change,
                Modifier.weight(1f).focusRequester(focus),
                singleLine = true,
                textStyle = KeepType.search.copy(color = theme.onSurface),
                cursorBrush = SolidColor(theme.primary),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
                decorationBox = { input ->
                    Box {
                        if (query.isEmpty()) Text(hint, color = theme.onSurfaceVariant, style = KeepType.search,
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                        input()
                    }
                },
            )
            if (query.isNotEmpty()) Action(KeepIcons.close, R.string.search_clear) { change("") }
        }
        HorizontalDivider(thickness = with(LocalDensity.current) { 1.dp.roundToPx().toDp() },
            color = theme.outlineVariant)
    }
    if (filter.isNotEmpty()) {
        val value = filter.substringAfter(':')
        val label = when {
            filter in categories -> stringResource(categories.getValue(filter).name)
            filter.startsWith("color:") -> stringArrayResource(R.array.color_names)[colors.indexOf(value)]
            filter.startsWith("label:") -> labels[value].orEmpty()
            filter.startsWith("thing:") -> thingNames[value]?.let { stringResource(it.first) } ?: value
            else -> value
        }
        InputChip(
            selected = true,
            onClick = clearFilter,
            label = { Text(label, maxLines=1, overflow=TextOverflow.Ellipsis) },
            trailingIcon = { Icon(Icons.Outlined.Close, stringResource(R.string.search_clear), Modifier.size(18.dp)) },
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
    LaunchedEffect(Unit) { if (filter.isEmpty()) focus.requestFocus() }
}

@Composable
internal fun SearchCategories(
    account: Account, notes: List<JSONObject>, labels: List<JSONObject>, select: (String) -> Unit,
) {
    val keyboard = LocalSoftwareKeyboardController.current
    val theme = MaterialTheme.colorScheme
    fun pick(filter: String) {
        keyboard?.hide()
        select(filter)
    }
    // Measured on the reference: 48 dp section headings (14 sp medium, 18 dp inset) and a
    // four-column grid 8 dp from the edges, each cell 88 dp wide with a 72 x 56 dp
    // secondaryContainer pill and a 12 sp medium label.
    @Composable
    fun group(title: Int, more: (@Composable () -> Unit)? = null, tiles: List<@Composable () -> Unit>) {
        Row(Modifier.fillMaxWidth().height(48.dp).padding(start = 18.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(title), Modifier.weight(1f).semantics { heading() },
                style = keepStyle(14f, 500), color = theme.onSurface)
            more?.invoke()
        }
        BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 8.dp)) {
            val gap = ((maxWidth - 88.dp * 4) / 3).coerceAtLeast(0.dp)
            Column {
                tiles.chunked(4).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(gap)) { row.forEach { it() } }
                }
            }
        }
    }
    @Composable
    fun tile(label: String, key: String, icon: ImageVector? = null, color: Color? = null, caption: Boolean = true) {
        Column(
            Modifier.width(88.dp).height(93.dp)
                .semantics(mergeDescendants = true) { if (!caption) contentDescription = label }
                .clickable(role = Role.Button) { pick(key) }
                .padding(top = if (caption) 2.dp else 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                Modifier.size(72.dp, 56.dp).background(color ?: theme.secondaryContainer, CircleShape)
                    .then(if (color != null) Modifier.border(1.dp, theme.outline, CircleShape) else Modifier),
                contentAlignment = Alignment.Center,
            ) {
                if (icon != null) Icon(icon, null, tint = if (color != null) theme.primary else theme.onSecondaryContainer)
                else if (color == null)
                    Text(label.take(1).uppercase(), style = keepStyle(22f), color = theme.onSecondaryContainer)
            }
            if (caption) Text(label, Modifier.padding(top = 8.dp), maxLines = 1,
                overflow = TextOverflow.Ellipsis, style = keepStyle(12f, 500), color = theme.onSurface,
                textAlign = TextAlign.Center)
        }
    }
    val people = remember(notes, account) {
        notes.flatMap { it.rows("collaborators") }.map { it.optString("email") }
            .filter { it.isNotBlank() && it!=account.email }.distinct()
    }
    val usedColors = remember(notes) { notes.map { it.optString("color") }.toSet() }
    val present = remember(notes) {
        categories.keys.filter { key -> notes.any { it.hasFilter(key) } }.toSet()
    }
    val usedLabels = remember(notes, labels) {
        labels.filter { label -> notes.any { label.id in it.ids() } }
    }
    Column(Modifier.background(theme.surfaceContainer).fillMaxSize()
        .verticalScroll(rememberScrollState()).padding(top = 10.dp, bottom = 24.dp)) {
        if (present.isNotEmpty()) group(R.string.types, tiles = categories.filterKeys { it in present }
            .map { (key, type) -> @Composable { tile(stringResource(type.name), key, type.icon) } })
        if (usedLabels.isNotEmpty()) group(R.string.labels, tiles = usedLabels.map {
            @Composable { tile(it.getString("name"), "label:" + it.id, KeepIcons.label) } })
        if (people.isNotEmpty()) group(R.string.people, tiles = people.map { @Composable { tile(it, "person:$it") } })
        val things = remember(notes) {
            val found = notes.flatMap { Things.classify(it) }.toSet()
            thingNames.keys.filter { it in found }
        }
        if (things.isNotEmpty()) {
            var all by rememberSaveable { mutableStateOf(false) }
            val shown = if (all) things else things.take(4)
            group(R.string.things,
                more = if (things.size > 4) ({
                    TextButton({ all = !all }) {
                        Text(stringResource(if (all) R.string.search_less else R.string.search_more),
                            style = keepStyle(14f, 500), color = theme.primary)
                    }
                }) else null,
                tiles = shown.map { key ->
                    val (name, icon) = thingNames.getValue(key)
                    val thing: @Composable () -> Unit = { tile(stringResource(name), "thing:$key", icon) }
                    thing
                })
        }
        if (usedColors.isNotEmpty()) {
            val names = stringArrayResource(R.array.color_names)
            val swatches = colors.withIndex().filter { it.value in usedColors }.map { (index, color) ->
                val swatch: @Composable () -> Unit = {
                    tile(stringResource(R.string.color_swatch, names[index]), "color:$color",
                        if (index == 0) KeepIcons.formatColorReset else null,
                        color = if (index == 0) theme.surface else noteColor(obj("color" to color)), caption = false)
                }
                swatch
            }
            group(R.string.colors, tiles = swatches)
        }
    }
}
