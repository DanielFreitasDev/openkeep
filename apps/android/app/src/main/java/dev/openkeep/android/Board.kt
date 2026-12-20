package dev.openkeep.android

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.staggeredgrid.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

fun JSONObject.plain() =
    android.text.Html.fromHtml(optString("bodyHtml"), android.text.Html.FROM_HTML_MODE_COMPACT)
        .toString()
        .trim()

private fun JSONObject.matches(query: String) =
    query.trim().split(" ").all { term ->
        when (term) {
            "is:list" -> optString("type") == "list"
            "has:link" -> optBoolean("hasLinks")
            "is:shared" -> rows("collaborators").size > 1
            else ->
                when {
                    term.startsWith("color:") -> optString("color") == term.drop(6)
                    term.startsWith("has:") ->
                        rows("attachments").any { it.optString("kind") == term.drop(4) }
                    else ->
                        (optString("title") +
                                " " +
                                plain() +
                                " " +
                                rows("items").joinToString { it.optString("text") } +
                                rows("attachments").joinToString { it.optString("text") })
                            .contains(term, true)
                }
        }
    }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Action(icon: ImageVector, label: Int, click: () -> Unit) {
    val description = stringResource(label)
    TooltipBox(
        positionProvider = TooltipDefaults.rememberPlainTooltipPositionProvider(),
        tooltip = { PlainTooltip { Text(description) } },
        state = rememberTooltipState(),
    ) {
        IconButton(onClick = click) { Icon(icon, description) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Board(
    account: Account,
    notes: List<JSONObject>,
    labels: List<JSONObject>,
    selected: Set<String>,
    select: (Set<String>) -> Unit,
    open: (String) -> Unit,
    create: (JSONObject, String?) -> Unit,
    save: (JSONObject) -> Unit,
    mutate: (String) -> Unit,
    menu: (String) -> Unit,
    busy: Boolean,
    status: Int,
    sync: () -> Unit,
) {
    val prefs = Account.prefs(LocalContext.current)
    var grid by remember { mutableStateOf(prefs.getBoolean("grid", true)) }
    var order by remember { mutableIntStateOf(prefs.getInt("order", 0)) }
    var sorting by remember { mutableStateOf(false) }
    var section by rememberSaveable { mutableStateOf(R.string.notes) }
    var label by rememberSaveable { mutableStateOf("") }
    var query by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    var fab by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val visible =
        remember(notes, section, label, query, order) {
            notes
                .filter { n ->
                    when {
                        section == R.string.trash -> !n.isNull("trashedAt")
                        !n.isNull("trashedAt") -> false
                        section == R.string.templates -> n.optBoolean("isTemplate")
                        n.optBoolean("isTemplate") -> false
                        label != "" -> label in n.ids()
                        section == R.string.archive -> n.optBoolean("archived")
                        section == R.string.reminders -> !n.isNull("reminder")
                        else -> query.isNotEmpty() || !n.optBoolean("archived")
                    } && (query.isEmpty() || n.matches(query))
                }
                .let { list ->
                    when (order) {
                        1 -> list.sortedByDescending { it.optString("updatedAt") }
                        2 -> list.sortedByDescending { it.optString("createdAt") }
                        3 -> list.sortedBy { it.optString("title").lowercase() }
                        else -> list.sortedBy { it.optString("position") }
                    }
                }
        }
    val gridState = rememberLazyStaggeredGridState()
    val feedback = LocalHapticFeedback.current
    val groups = visible.partition { it.optBoolean("pinned") }
    val chosen = notes.filter { it.id in selected }
    val theme = MaterialTheme.colorScheme
    fun navigate(id: Int, tag: String = "") {
        section = id
        label = tag
        query = ""
        searching = false
        select(emptySet())
        scope.launch { drawer.close() }
    }
    BackHandler(fab || searching || selected.isNotEmpty() || section != R.string.notes) {
        when {
            fab -> fab = false
            selected.isNotEmpty() -> select(emptySet())
            searching -> {
                searching = false
                query = ""
            }
            else -> navigate(R.string.notes)
        }
    }
    ModalNavigationDrawer(
        drawerState = drawer,
        drawerContent = {
            ModalDrawerSheet {
                Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 12.dp)) {
                    Text(
                        "OpenKeep",
                        Modifier.padding(18.dp),
                        style = MaterialTheme.typography.headlineSmall,
                    )
                    @Composable
                    fun row(
                        id: Int,
                        icon: ImageVector,
                        tag: JSONObject? = null,
                        click: () -> Unit = { navigate(id, tag?.id.orEmpty()) },
                    ) {
                        NavigationDrawerItem(
                            label = { Text(tag?.optString("name") ?: stringResource(id)) },
                            icon = { Icon(icon, null) },
                            selected = section == id && label == tag?.id.orEmpty(),
                            badge = {
                                if (tag != null)
                                    Action(Icons.Outlined.Edit, R.string.edit_label) {
                                        menu("label/" + tag.id)
                                    }
                            },
                            onClick = click,
                        )
                    }
                    row(R.string.notes, Icons.AutoMirrored.Outlined.Notes)
                    row(R.string.reminders, Icons.Outlined.Notifications)
                    HorizontalDivider(Modifier.padding(vertical = 8.dp))
                    labels.forEach { row(R.string.labels, Icons.AutoMirrored.Outlined.Label, it) }
                    row(R.string.new_label, Icons.Outlined.Add) { menu("newLabel") }
                    HorizontalDivider(Modifier.padding(vertical = 8.dp))
                    row(R.string.archive, Icons.Outlined.Archive)
                    row(R.string.trash, Icons.Outlined.Delete)
                    row(R.string.templates, Icons.Outlined.Description)
                    row(R.string.settings, Icons.Outlined.Settings) { menu("account") }
                    Box {
                        row(R.string.sort, Icons.AutoMirrored.Outlined.Sort) { sorting = true }
                        DropdownMenu(sorting, { sorting = false }) {
                            listOf(
                                    R.string.manual,
                                    R.string.edited,
                                    R.string.created,
                                    R.string.ed_title,
                                )
                                .forEachIndexed { i, name ->
                                    DropdownMenuItem(
                                        text = { Text(stringResource(name)) },
                                        onClick = {
                                            order = i
                                            prefs.edit().putInt("order", i).apply()
                                            sorting = false
                                            scope.launch { drawer.close() }
                                        },
                                    )
                                }
                        }
                    }
                    row(R.string.sync, Icons.Outlined.Refresh) {
                        sync()
                        scope.launch { drawer.close() }
                    }
                }
            }
        },
    ) {
        Box(Modifier.fillMaxSize().background(theme.background).safeDrawingPadding()) {
            Column {
                if (selected.isEmpty() && !searching)
                    Row(
                        Modifier.fillMaxWidth()
                            .padding(start = 20.dp, end = 12.dp, top = 12.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Image(
                            androidx.compose.ui.res.painterResource(R.drawable.notebook),
                            null,
                            Modifier.size(33.dp),
                        )
                        Text(
                            "OpenKeep",
                            Modifier.weight(1f),
                            style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Bold,
                            color = theme.primary,
                        )
                        Action(Icons.Outlined.AccountCircle, R.string.account) { menu("account") }
                    }
                Surface(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, theme.outlineVariant),
                    color = theme.surfaceContainer,
                ) {
                    Row(
                        Modifier.heightIn(min = 56.dp).padding(horizontal = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (selected.isNotEmpty()) {
                            Action(Icons.Outlined.Close, R.string.cancel) { select(emptySet()) }
                            Text(selected.size.toString(), Modifier.weight(1f))
                            if (section == R.string.trash) {
                                Action(Icons.Outlined.Restore, R.string.restore) {
                                    mutate("restore")
                                }
                                Action(Icons.Outlined.DeleteForever, R.string.purge) {
                                    menu("purge")
                                }
                            } else {
                                Action(
                                    Icons.Outlined.PushPin,
                                    if (chosen.all { it.optBoolean("pinned") }) R.string.ed_unpin
                                    else R.string.ed_pin,
                                ) {
                                    mutate("pin")
                                }
                                Action(Icons.Outlined.Palette, R.string.palette) { menu("palette") }
                                Action(Icons.Outlined.Archive, R.string.archive) {
                                    mutate("archive")
                                }
                                Action(Icons.Outlined.MoreVert, R.string.ed_more) { menu("more") }
                            }
                        } else {
                            if (searching)
                                Action(Icons.AutoMirrored.Outlined.ArrowBack, R.string.ed_back) {
                                    query = ""
                                    searching = false
                                }
                            else
                                Action(Icons.Outlined.Menu, R.string.menu) {
                                    scope.launch { drawer.open() }
                                }
                            val hint =
                                when {
                                    searching || section == R.string.notes ->
                                        stringResource(R.string.search)
                                    else ->
                                        labels.find { it.id == label }?.optString("name")
                                            ?: stringResource(section)
                                }
                            if (searching) {
                                val focus = remember { androidx.compose.ui.focus.FocusRequester() }
                                BasicTextField(
                                    query,
                                    { query = it },
                                    Modifier.weight(1f).focusRequester(focus).semantics {
                                        contentDescription = hint
                                    },
                                    singleLine = true,
                                    textStyle =
                                        TextStyle(color = theme.onSurface, fontSize = 16.sp),
                                    cursorBrush = SolidColor(theme.primary),
                                )
                                LaunchedEffect(Unit) { focus.requestFocus() }
                                Action(Icons.Outlined.Close, R.string.cancel) { query = "" }
                            } else {
                                Text(
                                    hint,
                                    Modifier.weight(1f)
                                        .clickable { searching = true }
                                        .padding(vertical = 14.dp),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Action(
                                    if (grid) Icons.Outlined.ViewAgenda
                                    else Icons.Outlined.GridView,
                                    if (grid) R.string.list else R.string.grid,
                                ) {
                                    grid = !grid
                                    prefs.edit().putBoolean("grid", grid).apply()
                                }
                            }
                        }
                    }
                }
                if (section == R.string.trash && visible.isNotEmpty()) {
                    TextButton({ menu("emptyTrash") }) {
                        Text(stringResource(R.string.empty_trash))
                    }
                }
                if (status != 0)
                    Text(
                        stringResource(status),
                        Modifier.clickable {
                                if (status == R.string.expired) menu("account") else sync()
                            }
                            .padding(12.dp),
                        color = theme.error,
                    )
                if (searching)
                    Row(
                        Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp)
                    ) {
                        listOf(
                                R.string.checklist to "is:list",
                                R.string.image to "has:image",
                                R.string.audio to "has:audio",
                                R.string.draw to "has:drawing",
                                R.string.links to "has:link",
                                R.string.shared to "is:shared",
                            )
                            .forEach { (id, value) ->
                                FilterChip(
                                    query.contains(value),
                                    {
                                        query =
                                            if (query.contains(value))
                                                query.replace(value, "").trim()
                                            else "$value $query"
                                    },
                                    { Text(stringResource(id)) },
                                    Modifier.padding(end = 6.dp),
                                )
                            }
                    }
                if (visible.isEmpty())
                    Column(
                        Modifier.fillMaxSize(),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        if (busy) CircularProgressIndicator()
                        else {
                            Icon(
                                Icons.AutoMirrored.Outlined.Notes,
                                null,
                                Modifier.size(116.dp),
                                tint = Color(0xfffbbc04),
                            )
                            Text(
                                stringResource(
                                    if (section == R.string.notes && query.isEmpty()) R.string.empty
                                    else R.string.none
                                ),
                                Modifier.padding(16.dp),
                            )
                        }
                    }
                else
                    LazyVerticalStaggeredGrid(
                        state = gridState,
                        modifier =
                            Modifier.drawWithContent {
                                drawContent()
                                val info = gridState.layoutInfo
                                if (
                                    gridState.isScrollInProgress &&
                                        info.totalItemsCount > info.visibleItemsInfo.size
                                ) {
                                    val unit = size.height / info.totalItemsCount
                                    val start = gridState.firstVisibleItemIndex * unit
                                    val end =
                                        (start + unit * info.visibleItemsInfo.size).coerceAtMost(
                                            size.height
                                        )
                                    val edge =
                                        if (layoutDirection == LayoutDirection.Rtl) 2.dp.toPx()
                                        else size.width - 2.dp.toPx()
                                    drawLine(
                                        theme.onSurface.copy(alpha = .44f),
                                        Offset(edge, start),
                                        Offset(edge, end),
                                        3.dp.toPx(),
                                        StrokeCap.Round,
                                    )
                                }
                            },
                        columns =
                            if (grid) StaggeredGridCells.Adaptive(156.dp)
                            else StaggeredGridCells.Fixed(1),
                        contentPadding =
                            PaddingValues(start = 16.dp, end = 16.dp, bottom = 110.dp, top = 8.dp),
                        verticalItemSpacing = 12.dp,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        listOf(groups.first, groups.second).forEachIndexed { index, group ->
                            if (group.isNotEmpty() && groups.first.isNotEmpty())
                                item(span = StaggeredGridItemSpan.FullLine) {
                                    Text(
                                        stringResource(
                                                if (index == 0) R.string.pinned else R.string.others
                                            )
                                            .uppercase(),
                                        Modifier.padding(start = 16.dp, top = 12.dp, bottom = 4.dp),
                                        style = MaterialTheme.typography.labelMedium,
                                        letterSpacing = 1.sp,
                                    )
                                }
                            items(group, key = { it.id }) { n ->
                                fun toggle() {
                                    select(
                                        if (n.id in selected) selected - n.id else selected + n.id
                                    )
                                }
                                var offset by remember { mutableStateOf(Offset.Zero) }
                                val latest by rememberUpdatedState(group)
                                val moving = offset != Offset.Zero
                                val mover =
                                    Modifier.zIndex(if (moving) 1f else 0f)
                                        .graphicsLayer {
                                            translationX = offset.x
                                            translationY = offset.y
                                            shadowElevation = if (moving) 8.dp.toPx() else 0f
                                            shape = RoundedCornerShape(16.dp)
                                        }
                                        .pointerInput(n.id, order) {
                                            if (order != 0) return@pointerInput
                                            detectDragGesturesAfterLongPress(
                                                onDragCancel = { offset = Offset.Zero },
                                                onDragEnd = {
                                                    val cards =
                                                        gridState.layoutInfo.visibleItemsInfo
                                                    val from = cards.find { it.key == n.id }
                                                    if (
                                                        from != null &&
                                                            offset.getDistance() >
                                                                viewConfiguration.touchSlop
                                                    ) {
                                                        val x =
                                                            from.offset.x +
                                                                from.size.width / 2 +
                                                                offset.x
                                                        val y =
                                                            from.offset.y +
                                                                from.size.height / 2 +
                                                                offset.y
                                                        val target =
                                                            cards.firstOrNull {
                                                                x >= it.offset.x &&
                                                                    y >= it.offset.y &&
                                                                    x <
                                                                        it.offset.x +
                                                                            it.size.width &&
                                                                    y < it.offset.y + it.size.height
                                                            }
                                                        val start =
                                                            latest.indexOfFirst { it.id == n.id }
                                                        val end =
                                                            latest.indexOfFirst {
                                                                it.id == target?.key
                                                            }
                                                        if (
                                                            start >= 0 && end >= 0 && start != end
                                                        ) {
                                                            val order = latest.toMutableList()
                                                            order.add(end, order.removeAt(start))
                                                            val range =
                                                                minOf(start, end)..maxOf(start, end)
                                                            if (
                                                                range.all {
                                                                    latest[it].has("position")
                                                                }
                                                            ) {
                                                                range.forEach { i ->
                                                                    save(
                                                                        order[i]
                                                                            .cloneNote()
                                                                            .put(
                                                                                "position",
                                                                                latest[i].getString(
                                                                                    "position"
                                                                                ),
                                                                            )
                                                                    )
                                                                }
                                                                select(emptySet())
                                                            }
                                                        }
                                                    }
                                                    offset = Offset.Zero
                                                },
                                                onDrag = { event, delta ->
                                                    event.consume()
                                                    offset += delta
                                                },
                                            )
                                        }
                                Box(mover) {
                                    Tile(
                                        account,
                                        n,
                                        n.id in selected,
                                        labels,
                                        { if (selected.isEmpty()) open(n.id) else toggle() },
                                        {
                                            feedback.performHapticFeedback(
                                                HapticFeedbackType.LongPress
                                            )
                                            toggle()
                                        },
                                    )
                                }
                            }
                        }
                    }
            }
            if (selected.isEmpty() && section != R.string.trash && !searching) {
                if (fab)
                    Box(
                        Modifier.fillMaxSize()
                            .background(theme.surface.copy(alpha = .9f))
                            .clickable { fab = false }
                    )
                Column(
                    Modifier.align(Alignment.BottomEnd).padding(16.dp),
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (fab)
                        listOf(
                                Triple("image", R.string.image, Icons.Outlined.Image),
                                Triple("draw", R.string.draw, Icons.Outlined.Brush),
                                Triple("audio", R.string.audio, Icons.Outlined.Mic),
                                Triple("list", R.string.checklist, Icons.Outlined.CheckBox),
                                Triple("text", R.string.text, Icons.Outlined.TextFields),
                            )
                            .forEach { (kind, name, icon) ->
                                ExtendedFloatingActionButton(
                                    onClick = {
                                        fab = false
                                        val n = newNote(kind == "list")
                                        if (label != "") n.put("labelIds", JSONArray().put(label))
                                        create(n, kind.takeIf { it !in listOf("text", "list") })
                                    },
                                    icon = { Icon(icon, null) },
                                    text = { Text(stringResource(name)) },
                                    shape = CircleShape,
                                )
                            }
                    ExtendedFloatingActionButton(
                        onClick = { fab = !fab },
                        icon = {
                            Icon(
                                if (fab) Icons.Outlined.Close else Icons.Outlined.Add,
                                stringResource(R.string.create),
                            )
                        },
                        text = {
                            Text(stringResource(if (fab) R.string.cancel else R.string.create))
                        },
                        containerColor = theme.primary,
                        contentColor = theme.onPrimary,
                        shape = RoundedCornerShape(12.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun Tile(
    account: Account,
    n: JSONObject,
    chosen: Boolean,
    labels: List<JSONObject>,
    click: () -> Unit,
    hold: () -> Unit,
) {
    val theme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(10.dp)
    val title = n.optString("title")
    val text = remember(n) { n.plain() }
    val items = n.rows("items")
    val image =
        n.rows("attachments").firstOrNull { it.optString("kind") in listOf("image", "drawing") }
    Box(
        Modifier.fillMaxWidth()
            .clip(shape)
            .background(noteColor(n))
            .border(
                if (chosen) 3.dp else 1.dp,
                if (chosen) theme.primary else theme.outlineVariant,
                shape,
            )
            .combinedClickable(onClick = click, onLongClick = hold)
            .semantics { selected = chosen }
    ) {
        Box(Modifier.matchParentSize()) { Background(n) }
        Column {
            Box(
                Modifier.fillMaxWidth()
                    .height(4.dp)
                    .background(
                        if (chosen || n.optBoolean("pinned")) theme.primary
                        else theme.primaryContainer
                    )
            )
            if (image != null)
                AsyncImage(
                    account.file(image.id),
                    stringResource(R.string.image),
                    Modifier.fillMaxWidth().heightIn(max = 280.dp),
                )
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (title.isNotEmpty())
                    Text(
                        title,
                        fontSize = 16.sp,
                        lineHeight = 22.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                if (text.isNotEmpty())
                    Text(
                        text,
                        fontSize = 14.sp,
                        lineHeight = 20.sp,
                        color = theme.onSurface.copy(alpha = .71f),
                        maxLines = 12,
                        overflow = TextOverflow.Ellipsis,
                    )
                if (n.optBoolean("locked")) Text(stringResource(R.string.locked))
                else if (title.isEmpty() && text.isEmpty() && items.isEmpty() && image == null)
                    Text(
                        stringResource(
                            if (n.rows("attachments").isEmpty()) R.string.untitled
                            else R.string.audio
                        )
                    )
                if (items.isNotEmpty())
                    Column {
                        items
                            .sortedBy { it.optBoolean("checked") }
                            .take(8)
                            .forEach { row ->
                                val check = row.optBoolean("checked")
                                Row(
                                    Modifier.padding(
                                        start = if (row.optInt("indent") == 1) 14.dp else 0.dp
                                    ),
                                    verticalAlignment = Alignment.Top,
                                ) {
                                    Icon(
                                        if (check) Icons.Outlined.CheckBox
                                        else Icons.Outlined.CheckBoxOutlineBlank,
                                        null,
                                        Modifier.padding(top = 2.dp, end = 5.dp).size(16.dp),
                                    )
                                    Text(
                                        row.optString("text"),
                                        fontSize = 14.sp,
                                        lineHeight = 20.sp,
                                        textDecoration =
                                            if (check) TextDecoration.LineThrough else null,
                                    )
                                }
                            }
                        if (items.size > 8)
                            Text("+ ${items.size-8}", style = MaterialTheme.typography.labelMedium)
                    }
                n.optJSONObject("reminder")?.let {
                    val whenDue =
                        java.util.Date.from(java.time.Instant.parse(it.getString("remindAt")))
                    Text(
                        java.text.DateFormat.getDateTimeInstance(
                                java.text.DateFormat.SHORT,
                                java.text.DateFormat.SHORT,
                            )
                            .format(whenDue),
                        style = MaterialTheme.typography.labelMedium,
                    )
                }
                for (tag in labels.filter { it.id in n.ids() }) Text(
                    tag.getString("name"),
                    Modifier.background(theme.onSurface.copy(.08f), CircleShape)
                        .padding(horizontal = 10.dp, vertical = 3.dp),
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }
    }
}
