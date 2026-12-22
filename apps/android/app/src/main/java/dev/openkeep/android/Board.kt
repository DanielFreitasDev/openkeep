package dev.openkeep.android

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.staggeredgrid.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Label
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

fun JSONObject.plain() =
    android.text.Html.fromHtml(optString("bodyHtml"), android.text.Html.FROM_HTML_MODE_COMPACT)
        .toString()
        .trim()

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Action(icon: ImageVector, label: Int, click: () -> Unit) {
    val description = stringResource(label)
    TooltipBox(
        positionProvider = TooltipDefaults.rememberPlainTooltipPositionProvider(),
        tooltip = { PlainTooltip { Text(description) } },
        state = rememberTooltipState(),
    ) {
        IconButton(onClick = click) { Icon(icon, description, tint = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Board(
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
    swipeArchive: (JSONObject) -> Unit = {},
    notices: Notices = remember { Notices() },
) {
    val prefs = Account.prefs(LocalContext.current)
    var layout by remember {
        mutableStateOf(when {
            prefs.getBoolean("compact",false) -> BoardLayout.Compact
            prefs.getBoolean("grid",true) -> BoardLayout.Grid
            else -> BoardLayout.List
        })
    }
    var order by remember { mutableIntStateOf(prefs.getInt("order", 0)) }
    var ascending by remember { mutableStateOf(prefs.getBoolean("ascending", order == 3)) }
    var filter by rememberSaveable { mutableStateOf("") }
    val labelNames = remember(labels) { labels.associate { it.id to it.optString("name") } }
    var section by rememberSaveable { mutableStateOf(R.string.notes) }
    var label by rememberSaveable { mutableStateOf("") }
    var query by rememberSaveable { mutableStateOf("") }
    var searching by rememberSaveable { mutableStateOf(false) }
    var fab by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val visible =
        remember(notes, section, label, query, order, ascending, filter, labelNames, searching) {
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
                        else -> searching || !n.optBoolean("archived")
                    } && (filter.isEmpty() || n.hasFilter(filter)) && n.matchesQuery(query, labelNames)
                }
                .let { list ->
                    val sorted = when (order) {
                        1 -> list.sortedBy { it.optString("updatedAt") }
                        2 -> list.sortedBy { it.optString("createdAt") }
                        3 -> list.sortedBy { it.optString("title").lowercase() }
                        else -> list.sortedBy { it.optString("position") }
                    }
                    if(order!=0 && !ascending) sorted.asReversed() else sorted
                }
        }
    val gap = dimensionResource(R.dimen.board_gap)
    val edge = dimensionResource(R.dimen.board_edge) + gap/2
    val gridState = rememberLazyStaggeredGridState()
    val feedback = LocalHapticFeedback.current
    val groups = visible.partition { it.optBoolean("pinned") }
    val chosen = notes.filter { it.id in selected }
    val theme = MaterialTheme.colorScheme
    fun leaveSearch() {
        searching=false
        query=""
        filter=""
    }
    fun navigate(id:Int, tag:String="") {
        section=id
        label=tag
        leaveSearch()
        select(emptySet())
        scope.launch {
            drawer.close()
            gridState.scrollToItem(0)
        }
    }
    BackHandler(fab || searching || selected.isNotEmpty() || section != R.string.notes) {
        when {
            fab->fab=false
            selected.isNotEmpty()->select(emptySet())
            searching->leaveSearch()
            else -> navigate(R.string.notes)
        }
    }
    ModalNavigationDrawer(
        drawerState=drawer, gesturesEnabled=!fab && selected.isEmpty(),
        drawerContent={
            BoardDrawer(labels,section,label,::navigate, {
                menu(it)
                scope.launch { drawer.close() }
            }) {
                sync()
                scope.launch { drawer.close() }
            }
        },
    ){
        Box(Modifier.fillMaxSize().background(theme.surfaceContainer).safeDrawingPadding()) {
            Column {
                val hidden by remember { derivedStateOf {
                    gridState.canScrollBackward && gridState.lastScrolledForward && gridState.canScrollForward
                }}
                when {
                    selected.isNotEmpty() -> SelectionHeader(chosen,section==R.string.trash,
                        {select(emptySet())},mutate, menu)
                    searching -> SearchHeader(query,{query=it},filter,{filter=""},labelNames,::leaveSearch)
                    else -> AnimatedVisibility(!hidden || visible.isEmpty() || section!=R.string.notes) {
                        BoardHeader(
                            if(section==R.string.notes) null else labelNames[label] ?: stringResource(section),
                            account.email,layout,order,ascending,
                            sort = { value ->
                                ascending = if(order==value) !ascending else value==3
                                order=value
                                prefs.edit().putInt("order",order).putBoolean("ascending",ascending).apply()
                                scope.launch { gridState.scrollToItem(0) }
                            },
                            layoutChange = {
                                layout=it
                                prefs.edit().putBoolean("grid",it==BoardLayout.Grid)
                                    .putBoolean("compact",it==BoardLayout.Compact).apply()
                            },
                            search = { searching=true },
                            drawer = { scope.launch { drawer.open() } },
                            account = {menu("account")},
                            emptyTrash = if (section==R.string.trash && visible.isNotEmpty()) ({ menu("emptyTrash") }) else null,
                        )
                    }
                }
                if (section==R.string.trash && visible.isNotEmpty()) TrashBanner(account)
                if(status!=0) Text(
                    stringResource(status),
                    Modifier.fillMaxWidth().clickable {
                        if(status==R.string.expired) menu("account") else sync()
                    }.padding(12.dp),
                    color=theme.error,
                )
                val emptySearch=searching && query.isBlank() && filter.isEmpty()
                var pulled by remember { mutableStateOf(false) }
                LaunchedEffect(busy) { if (!busy) pulled=false }
                if(emptySearch) SearchCategories(account,visible,labels){filter=it}
                else PullToRefreshBox(
                    isRefreshing = pulled && busy, onRefresh = {pulled=true;sync()},
                    modifier = Modifier.fillMaxSize(),
                ) {
                    if (visible.isEmpty()) {
                        EmptyBoard(section, busy, searching)
                    } else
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
                            if (layout==BoardLayout.Grid) StaggeredGridCells.Fixed(maxOf(2, LocalConfiguration.current.screenWidthDp / 185))
                            else StaggeredGridCells.Fixed(1),
                        contentPadding =
                            PaddingValues(start = edge, end = edge, bottom = 120.dp, top = 7.05.dp),
                        verticalItemSpacing = gap,
                        horizontalArrangement = Arrangement.spacedBy(gap),
                    ) {
                        listOf(groups.first, groups.second).forEachIndexed { index, group ->
                            if (group.isNotEmpty() && groups.first.isNotEmpty())
                                item(span = StaggeredGridItemSpan.FullLine) {
                                    Text(
                                        stringResource(
                                                if (index == 0) R.string.pinned else R.string.others
                                            )
,
                                        Modifier.padding(start = 16.dp, top = 12.dp, bottom = 8.dp, end = 50.dp).semantics {heading()},
                                        style = KeepType.section,
                                        color = theme.onSurface,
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
                                    Modifier.animateItem().zIndex(if (moving) 1f else 0f)
                                        .graphicsLayer {
                                            translationX = offset.x
                                            translationY = offset.y
                                            shadowElevation = if (moving) 8.dp.toPx() else if(n.id in selected) 6.dp.toPx() else 0f
                                            shape = RoundedCornerShape(12.dp)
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
                                val canArchive = section in listOf(R.string.notes,R.string.archive) &&
                                    !searching && selected.isEmpty() && !moving
                                SwipeCard(mover,canArchive,n,swipeArchive) {
                                    Tile(
                                        account,
                                        n,
                                        n.id in selected,
                                        labels,
                                        searching || section==R.string.labels,
                                        layout==BoardLayout.Compact,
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
            }
            val creates = selected.isEmpty() && section != R.string.trash && !searching
            NoticeHost(notices, if (creates) 120.dp else 0.dp)
            if (creates)
                CreateMenu(fab,{fab=it}) { kind ->
                    val note=newNote(kind=="list")
                    if(label.isNotEmpty()) note.put("labelIds",JSONArray().put(label))
                    if(section==R.string.templates) note.put("isTemplate",true)
                    create(note,kind.takeUnless {it=="text" || it=="list"})
                }
        }
    }
}

@Composable
private fun SwipeCard(modifier:Modifier, enabled:Boolean, note:JSONObject,
    archive:(JSONObject)->Unit, content:@Composable () -> Unit) {
    val state=rememberSwipeToDismissBoxState(positionalThreshold={it*.55f})
    val scope=rememberCoroutineScope()
    // onDismiss fires once the card has settled off screen. Reacting to currentValue instead
    // (it flips mid-fling) let the reset race the fling and left the card stuck off screen.
    SwipeToDismissBox(
        state=state, modifier=modifier, gesturesEnabled=enabled, backgroundContent={},
        onDismiss={
            archive(note)
            scope.launch { state.snapTo(SwipeToDismissBoxValue.Settled) }
        },
    ){content()}
}

@Composable
private fun EmptyBoard(section:Int, busy:Boolean, searching:Boolean){
    val (icon, message) = when {
        searching->Icons.Outlined.Search to R.string.no_matching_notes
        section==R.string.archive->KeepIcons.archive to R.string.empty_archive
        section==R.string.trash->KeepIcons.delete to R.string.empty_trash_hint
        section==R.string.labels->KeepIcons.label to R.string.empty_label
        section==R.string.reminders->KeepIcons.notifications to R.string.empty_reminders
        else-> KeepIcons.lightbulb to R.string.empty
    }
    // The reference centers its empty state in the window, not under the bar: pad the bottom
    // by this container's distance from the window top.
    var top by remember { mutableStateOf(0.dp) }
    val density = LocalDensity.current
    Column(Modifier.fillMaxSize()
        .onGloballyPositioned { top = with(density) { it.positionInWindow().y.toDp() } }
        .verticalScroll(rememberScrollState()).padding(start=14.dp,end=14.dp,top=7.6.dp,bottom=top),
        horizontalAlignment=Alignment.CenterHorizontally,
        verticalArrangement=Arrangement.Center) {
        if(busy) CircularProgressIndicator()
        else {
            Icon(icon,null,Modifier.size(120.dp),
                tint=if(MaterialTheme.colorScheme.surface.luminance()>.5f) Color(0xfffbbc04) else Color(0xffe8eaed))
            Text(stringResource(message),Modifier.padding(top=16.dp),style=keepStyle(14f),
                color=MaterialTheme.colorScheme.onSurface,textAlign=TextAlign.Center)
        }
    }
}


/**
 * Keep's trash banner: plain text on the page with a hairline and a close button, dismissed
 * for good. The retention comes from the server (/api/meta), so it stays truthful.
 */
@Composable
private fun TrashBanner(account: Account) {
    val context = LocalContext.current
    val prefs = remember { Account.prefs(context) }
    var shown by remember { mutableStateOf(!prefs.getBoolean("trash_banner_closed", false)) }
    if (!shown) return
    var days by remember { mutableStateOf(7) }
    LaunchedEffect(account) {
        days = withContext(Dispatchers.IO) {
            runCatching { org.json.JSONObject(account.request("GET", "/api/meta")).optInt("trashRetentionDays", 7) }
                .getOrDefault(7).also { prefs.edit().putInt("trash_retention_days", it).apply() }
        }
    }
    val theme = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).height(72.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            if (days == 7) stringResource(R.string.trash_banner_week) else stringResource(R.string.trash_banner_days, days),
            Modifier.weight(1f).padding(start = 12.dp, end = 12.dp),
            style = keepStyle(14f), color = theme.onSurface,
        )
        VerticalDivider(Modifier.height(24.dp), with(LocalDensity.current) { 1.dp.roundToPx().toDp() }, theme.outlineVariant)
        Box(Modifier.padding(start = 12.dp, end = 12.dp).size(48.dp).clickable(role = Role.Button) {
            prefs.edit().putBoolean("trash_banner_closed", true).apply(); shown = false
        }, contentAlignment = Alignment.Center) {
            Icon(KeepIcons.close, stringResource(R.string.trash_banner_close), tint = theme.onSurfaceVariant)
        }
    }
}
