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

private val categories = linkedMapOf(
    "is:reminder" to NoteType(R.string.reminders, BoardIcons.reminders),
    "is:list" to NoteType(R.string.search_lists, BoardIcons.checklist),
    "has:image" to NoteType(R.string.search_images, BoardIcons.image),
    "has:audio" to NoteType(R.string.search_audio, BoardIcons.microphone),
    "has:drawing" to NoteType(R.string.search_drawings, BoardIcons.draw),
    "has:link" to NoteType(R.string.search_links, Icons.Outlined.Link),
    "is:shared" to NoteType(R.string.shared, Icons.Outlined.Group),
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
        if (it in categories || it.startsWith("color:") || it.startsWith("has:")) hasFilter(it)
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
    Row(
        Modifier.fillMaxWidth().background(theme.surfaceContainerHigh)
            .heightIn(min = 64.dp).padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Action(Icons.AutoMirrored.Outlined.ArrowBack, R.string.ed_back, back)
        BasicTextField(
            query, change,
            Modifier.weight(1f).focusRequester(focus).semantics { contentDescription = hint },
            singleLine = true,
            textStyle = MaterialTheme.typography.bodyLarge.copy(color=theme.onSurface),
            cursorBrush = SolidColor(theme.primary),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { keyboard?.hide() }),
            decorationBox = { input ->
                Box {
                    if (query.isEmpty()) Text(hint, color=theme.onSurfaceVariant,
                        maxLines=1, overflow = TextOverflow.Ellipsis)
                    input()
                }
            },
        )
        if (query.isNotEmpty()) Action(Icons.Outlined.Close, R.string.search_clear) { change("") }
    }
    if (filter.isNotEmpty()) {
        val value = filter.substringAfter(':')
        val label = when {
            filter in categories -> stringResource(categories.getValue(filter).name)
            filter.startsWith("color:") -> stringArrayResource(R.array.color_names)[colors.indexOf(value)]
            filter.startsWith("label:") -> labels[value].orEmpty()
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
    @Composable
    fun group(title: Int, content: @Composable RowScope.() -> Unit) {
        Text(
            stringResource(title), Modifier.padding(horizontal=18.dp, vertical=14.dp).semantics { heading() },
            style = MaterialTheme.typography.labelLarge,
        )
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal=8.dp), content=content)
    }
    @Composable
    fun tile(label: String, key: String, icon: ImageVector?=null, color: Color?=null) {
        Column(
            Modifier.width(88.dp).heightIn(min=92.dp).clip(MaterialTheme.shapes.medium)
                .clickable { pick(key) }.padding(horizontal=8.dp).padding(top=2.dp, bottom=8.dp),
            horizontalAlignment=Alignment.CenterHorizontally,
            verticalArrangement=Arrangement.spacedBy(8.dp),
        ) {
            Box(
                Modifier.fillMaxWidth().height(56.dp).background(color ?: theme.secondaryContainer, CircleShape)
                    .then(if (color!=null) Modifier.border(1.dp, theme.outlineVariant, CircleShape) else Modifier),
                contentAlignment=Alignment.Center,
            ) {
                if (icon!=null) Icon(icon, null, tint=theme.onSecondaryContainer)
                else if (color==null)
                    Text(label.take(1).uppercase(), style=MaterialTheme.typography.titleLarge, color=theme.onSecondaryContainer)
            }
            Text(label, maxLines=2, overflow=TextOverflow.Ellipsis, style=MaterialTheme.typography.labelMedium,
                color=theme.onSurfaceVariant, textAlign=TextAlign.Center)
        }
    }
    val people = remember(notes, account) {
        notes.flatMap { it.rows("collaborators") }.map { it.optString("email") }
            .filter { it.isNotBlank() && it!=account.email }.distinct()
    }
    val usedColors = remember(notes) { notes.map { it.optString("color") }.toSet() }
    Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom=24.dp)) {
        group(R.string.types) {
            categories.forEach { (key, type) -> tile(stringResource(type.name),key,type.icon) }
        }
        if (labels.isNotEmpty()) group(R.string.labels) {
            labels.forEach { tile(it.getString("name"), "label:"+it.id, Icons.AutoMirrored.Outlined.Label) }
        }
        if (people.isNotEmpty()) group(R.string.people) {
            people.forEach { tile(it, "person:$it") }
        }
        if (usedColors.isNotEmpty()) group(R.string.colors) {
            val names = stringArrayResource(R.array.color_names)
            colors.forEachIndexed { index, color ->
                if (color in usedColors) tile(names[index], "color:$color", color = noteColor(obj("color" to color)))
            }
        }
    }
}
