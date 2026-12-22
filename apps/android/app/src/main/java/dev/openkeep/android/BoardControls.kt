package dev.openkeep.android

import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import org.json.JSONObject

@Composable
internal fun BoardHeader(
    title: String?, email: String, layout: BoardLayout, order: Int, ascending: Boolean,
    sort: (Int) -> Unit, layoutChange: (BoardLayout) -> Unit, search: () -> Unit,
    drawer: () -> Unit, account: () -> Unit, emptyTrash: (() -> Unit)? = null,
) {
    val theme = MaterialTheme.colorScheme
    if (title != null) {
        // Section views (reminders, archive, trash, a label): the reference draws a 74 dp
        // surface bar that also fills the status bar, a 56 dp navigation button, the title at
        // 60 dp and search plus layout actions flush right, with no account disc.
        val statusBar = WindowInsets.statusBars.getTop(LocalDensity.current).toFloat()
        Row(
            Modifier.fillMaxWidth()
                .drawBehind {
                    // The surface runs 9.9 dp past the 64 dp row, over the empty top of the grid.
                    drawRect(theme.surface, topLeft = Offset(0f, -statusBar),
                        size = Size(size.width, size.height + statusBar + 9.9.dp.toPx()))
                }
                .height(64.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(56.dp).clickable(role = Role.Button, onClick = drawer)
                .semantics { contentDescription = "" }, contentAlignment = Alignment.Center) {
                Icon(KeepIcons.menu, stringResource(R.string.menu), tint = theme.onSurfaceVariant)
            }
            Text(title, Modifier.weight(1f).padding(start = 4.dp), maxLines = 1,
                overflow = TextOverflow.Ellipsis, style = keepStyle(17.5f, display = true),
                color = theme.onSurface)
            if (emptyTrash != null) {
                // Trash: Keep offers only an overflow menu holding Empty Trash.
                Box {
                    var open by remember { mutableStateOf(false) }
                    Box(Modifier.size(40.dp, 48.dp).clickable(role = Role.Button) { open = true },
                        contentAlignment = Alignment.Center) {
                        Icon(KeepIcons.moreVert, stringResource(R.string.ed_more), tint = theme.onSurfaceVariant)
                    }
                    DropdownMenu(open, { open = false }) {
                        DropdownMenuItem({ Text(stringResource(R.string.empty_trash), style = keepStyle(16f)) },
                            { open = false; emptyTrash() })
                    }
                }
            } else {
                Action(KeepIcons.search, R.string.search, search)
                GridToggle(layout, layoutChange)
            }
        }
        return
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Action(KeepIcons.menu, R.string.menu, drawer)
        val hint = stringResource(R.string.search)
        run {
            Row(
                Modifier.weight(1f).heightIn(min=56.dp)
                    .clip(CircleShape).background(theme.surfaceBright)
                    .padding(end=4.dp),
                verticalAlignment=Alignment.CenterVertically,
            ) {
                // On launch Keep shows its product lockup centered in the pill before the hint;
                // OpenKeep shows its own name the same way, once per process.
                var lockup by remember { mutableStateOf(!LaunchLockup.shown) }
                LaunchedEffect(Unit) {
                    if (lockup) {
                        LaunchLockup.shown = true
                        kotlinx.coroutines.delay(1500)
                        lockup = false
                    }
                }
                Box(Modifier.weight(1f).clickable(role=Role.Button, onClick=search)) {
                    androidx.compose.animation.Crossfade(lockup, label="Search lockup") { brand ->
                        if (brand) Text("OpenKeep", Modifier.fillMaxWidth().padding(vertical=12.dp),
                            color=theme.onSurfaceVariant, style=keepStyle(22f, display=true),
                            textAlign=androidx.compose.ui.text.style.TextAlign.Center, maxLines=1)
                        else Text(
                            hint, Modifier.fillMaxWidth().padding(start=20.dp, top=16.dp,bottom=16.dp),
                            color=theme.onSurfaceVariant,
                            maxLines=1, overflow=TextOverflow.Ellipsis,
                            style=KeepType.search,
                        )
                    }
                }
                if (!lockup) {
                    GridToggle(layout,layoutChange)
                    Box {
                        var sorting by remember { mutableStateOf(false) }
                        Action(KeepIcons.sort, R.string.sort) { sorting=true }
                        DropdownMenu(sorting, {sorting=false}, Modifier.widthIn(min=224.dp)) {
                            listOf(0 to R.string.manual, 2 to R.string.created, 1 to R.string.edited, 3 to R.string.ed_title)
                                .forEach { (value, name) ->
                                    DropdownMenuItem(
                                        text = {Text(stringResource(name))},
                                        modifier = Modifier.semantics { selected = order == value },
                                        leadingIcon = {
                                            if (order==value) {
                                                if (order==0) Icon(Icons.Outlined.Check,null)
                                                else Icon(if(ascending) Icons.Outlined.ArrowUpward else Icons.Outlined.ArrowDownward,
                                                    stringResource(if(ascending) R.string.ascending else R.string.descending))
                                            } else Spacer(Modifier.size(24.dp))
                                        },
                                        onClick = {
                                            sort(value)
                                            sorting=false
                                        },
                                    )
                                }
                        }
                    }
                }
            }
        }
        val accountLabel = stringResource(R.string.account)
        IconButton(account, Modifier.semantics { contentDescription = accountLabel }) {
            Box(Modifier.size(32.dp).background(theme.primary, CircleShape)
                .clearAndSetSemantics { }, contentAlignment=Alignment.Center) {
                Text(email.take(1).uppercase(), color=theme.onPrimary, style=MaterialTheme.typography.titleMedium)
            }

        }
    }
}

internal enum class BoardLayout(val label:Int, val glyph:ImageVector) {
    Grid(R.string.grid, KeepIcons.gridView),
    List(R.string.list, KeepIcons.viewAgenda),
    Compact(R.string.compact, BoardIcons.compact),
}

@Composable
private fun GridToggle(layout: BoardLayout, change: (BoardLayout)->Unit) {
    var expanded by remember { mutableStateOf(false) }
    val next = if(layout==BoardLayout.Grid) BoardLayout.List else BoardLayout.Grid
    Box {
        Box(Modifier.size(48.dp).clip(CircleShape).combinedClickable(
            onClick={ change(next) }, onLongClick={expanded=true},
            onLongClickLabel=stringResource(R.string.choose_layout),role=Role.Button,
        ), contentAlignment=Alignment.Center){
            Icon(next.glyph,stringResource(next.label),tint=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        DropdownMenu(expanded,{expanded=false}) {
            BoardLayout.entries.forEach { item ->
                DropdownMenuItem(
                    text={Text(stringResource(item.label))},
                    leadingIcon={Icon(item.glyph,null)},
                    trailingIcon={if(item==layout) Icon(Icons.Outlined.Check,null)},
                    modifier=Modifier.semantics {selected=item==layout},
                    onClick={ change(item);expanded=false },
                )
            }
        }
    }
}

@Composable
internal fun SelectionHeader(
    chosen: List<JSONObject>, trash:Boolean, close: () -> Unit,
    mutate: (String) -> Unit, menu: (String) -> Unit,
) {
    // Keep's selection bar: surface (also behind the status bar), close, the count, then pin,
    // reminder, color, labels and an overflow that holds archive and the rest.
    val pinned=chosen.all { it.optBoolean("pinned") }
    val theme=MaterialTheme.colorScheme
    val statusBar=WindowInsets.statusBars.getTop(LocalDensity.current).toFloat()
    Row(
        Modifier.fillMaxWidth()
            .drawBehind {
                drawRect(theme.surface, topLeft=Offset(0f,-statusBar),
                    size=Size(size.width,size.height+statusBar+9.9.dp.toPx()))
            }
            .height(64.dp).padding(end=4.dp),
        verticalAlignment=Alignment.CenterVertically,
    ) {
        Box(Modifier.size(56.dp).clickable(role=Role.Button,onClick=close),contentAlignment=Alignment.Center) {
            Icon(KeepIcons.close,stringResource(R.string.cancel),tint=theme.onSurfaceVariant)
        }
        Text(chosen.size.toString(),Modifier.weight(1f).padding(start=4.dp),style=keepStyle(17.5f,display=true),
            color=theme.onSurface,maxLines=1)
        if (trash) {
            Action(KeepIcons.restore,R.string.restore) { mutate("restore") }
            Action(KeepIcons.deleteForever,R.string.purge) { menu("purge") }
        } else {
            Action(if(pinned) KeepIcons.pinned else KeepIcons.pin,
                if(pinned) R.string.ed_unpin else R.string.ed_pin) { mutate("pin") }
            Action(KeepIcons.addAlert,R.string.ed_reminder) { menu("reminder") }
            Action(KeepIcons.palette,R.string.palette) { menu("palette") }
            Action(KeepIcons.label,R.string.labels) { menu("labels") }
            Box(Modifier.size(40.dp,48.dp).clickable(role=Role.Button){ menu("more") },contentAlignment=Alignment.Center) {
                Icon(KeepIcons.moreVert,stringResource(R.string.ed_more),tint=theme.onSurfaceVariant)
            }
        }
    }
}

@Composable
internal fun BoardDrawer(
    labels: List<JSONObject>, section: Int, label: String,
    navigate: (Int,String) -> Unit, menu:(String) -> Unit, sync: () -> Unit,
) {
    // Geometry and type measured on the reference drawer (320 dp sheet, 55 dp rows, a 12 dp
    // inset pill, icon at 28 dp, text at 68 dp, 14 sp Google Sans Text, hairline dividers).
    val theme=MaterialTheme.colorScheme
    val context=LocalContext.current
    val resources = androidx.compose.ui.platform.LocalResources.current
    val hairline=with(LocalDensity.current){ 1.dp.roundToPx().toDp() }
    ModalDrawerSheet(
        Modifier.width(320.dp),
        drawerShape=RoundedCornerShape(topEnd=16.dp,bottomEnd=16.dp),
        drawerContainerColor=theme.surface,
    ) {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            Text("OpenKeep", Modifier.padding(start=20.dp,top=20.dp,bottom=20.dp).height(25.dp),
                style=keepStyle(20f, display=true), color=theme.onSurfaceVariant)
            @Composable
            fun row(id:Int, icon:ImageVector, tag:JSONObject?=null,
                click: () -> Unit = {navigate(id,tag?.id.orEmpty())}) {
                val active=section==id && label==tag?.id.orEmpty()
                Row(
                    Modifier.padding(horizontal=12.dp).fillMaxWidth().height(55.dp).clip(CircleShape)
                        .background(if(active) theme.primaryContainer else Color.Transparent)
                        .clickable(role=Role.Button,onClick=click).semantics { selected=active }
                        .padding(start=16.dp,end=16.dp),
                    horizontalArrangement=Arrangement.spacedBy(16.dp),
                    verticalAlignment=Alignment.CenterVertically,
                ) {
                    val ink=if(active) theme.onPrimaryContainer else theme.onSurface
                    Icon(icon,null,tint=ink)
                    Text(tag?.optString("name") ?: stringResource(id),Modifier.weight(1f),
                        maxLines=1,overflow=TextOverflow.Ellipsis,color=ink,style=KeepType.drawer)
                }
            }
            @Composable
            fun divider() = HorizontalDivider(
                Modifier.padding(start=28.dp,end=28.dp,top=8.dp,bottom=8.dp),hairline,theme.outlineVariant)
            row(R.string.notes,KeepIcons.lightbulb)
            row(R.string.reminders,KeepIcons.notifications)
            divider()
            if(labels.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().height(46.dp).padding(start=28.dp,end=22.dp),
                    verticalAlignment=Alignment.CenterVertically){
                    Text(stringResource(R.string.labels),Modifier.weight(1f),style=KeepType.drawer,
                        color=theme.onSurfaceVariant)
                    TextButton({menu("editLabels")},contentPadding=PaddingValues(horizontal=12.dp)){
                        Text(stringResource(R.string.edit_labels),
                            style=keepStyle(12f),color=theme.onSurfaceVariant)
                    }
                }
            }
            labels.forEach { tag ->
                row(R.string.labels,KeepIcons.label,tag)
            }
            Row(
                Modifier.padding(horizontal=12.dp).fillMaxWidth().height(55.dp).clip(CircleShape)
                    .clickable(role=Role.Button){menu("editLabels")}.padding(start=16.dp,end=16.dp),
                horizontalArrangement=Arrangement.spacedBy(16.dp),
                verticalAlignment=Alignment.CenterVertically,
            ) {
                Icon(KeepIcons.add,null,tint=theme.onSurface)
                Text(stringResource(R.string.new_label),style=keepStyle(12f,500),color=theme.onSurface)
            }
            divider()
            row(R.string.archive,KeepIcons.archive)
            row(R.string.trash,KeepIcons.delete)
            row(R.string.settings,KeepIcons.settings){
                context.startActivity(android.content.Intent(context,SettingsActivity::class.java))
                menu("")
            }
            row(R.string.help_feedback,KeepIcons.help){
                runCatching {
                    context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW,
                        android.net.Uri.parse(resources.getString(R.string.help_url))))
                }
            }
            divider()
            Text(stringResource(R.string.extras),Modifier.padding(start=28.dp,top=12.dp,bottom=12.dp),
                style=KeepType.drawer,color=theme.onSurfaceVariant)
            row(R.string.templates,Icons.Outlined.Description)
            row(R.string.sync,KeepIcons.refresh,click=sync)
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
internal fun BoxScope.CreateMenu(expanded:Boolean, change:(Boolean)->Unit, create:(String)->Unit) {
    val theme=MaterialTheme.colorScheme
    val prefs=Account.prefs(LocalContext.current)
    val size by animateDpAsState(if(expanded)56.dp else 80.dp,spring(.8f,380f),label="Create button")
    val turn by animateFloatAsState(if(expanded)135f else 0f,spring(.8f,380f),label="Create icon")
    val fill by animateColorAsState(if(expanded)theme.primary else theme.primaryContainer,spring(1f,1600f),label="Create color")
    val label=stringResource(if(expanded)R.string.ed_close else R.string.create)
    AnimatedVisibility(expanded, enter=fadeIn(),exit=fadeOut()) {
        Box(Modifier.fillMaxSize().background(theme.scrim.copy(.6f)).clickable { change(false) })
    }
    Column(Modifier.align(Alignment.BottomEnd).padding(start=16.dp,end=16.dp,bottom=40.dp),
        horizontalAlignment=Alignment.End,
        verticalArrangement=Arrangement.spacedBy(8.dp)) {
        androidx.compose.animation.AnimatedVisibility(expanded,
            modifier=Modifier.weight(1f, fill=false),
            enter=expandVertically(expandFrom=Alignment.Bottom,animationSpec=spring(.8f,380f))+fadeIn(),
            exit=shrinkVertically(shrinkTowards=Alignment.Bottom)+fadeOut(),
        ) {
            Column(Modifier.verticalScroll(rememberScrollState(),reverseScrolling=true),
                horizontalAlignment=Alignment.End,
                verticalArrangement=Arrangement.spacedBy(4.dp)) {
                listOf(
                    Triple("image",R.string.image,KeepIcons.image),
                    Triple("draw",R.string.draw,KeepIcons.drawing),
                    Triple("audio",R.string.audio,KeepIcons.audio),
                    Triple("list",R.string.checklist,KeepIcons.list),
                    Triple("text",R.string.text,KeepIcons.text),
                ).forEach { (kind,name,icon) ->
                    Surface(
                        onClick={change(false);create(kind)},
                        shape=CircleShape, color=theme.primaryContainer, contentColor=theme.onPrimaryContainer,
                    ) {
                        Row(Modifier.heightIn(min=56.dp).padding(horizontal=24.dp,vertical=8.dp),
                            verticalAlignment=Alignment.CenterVertically,
                            horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                            Icon(icon,null)
                            Text(stringResource(name),style=MaterialTheme.typography.titleMedium)
                        }
                    }
                }
            }
        }
        val shape=if(expanded) CircleShape else RoundedCornerShape(16.dp)
        // The button keeps the 80 dp slot and shrinks toward its top end, as in the reference.
        Box(Modifier.size(80.dp),contentAlignment=Alignment.TopEnd) {
        Box(Modifier.size(size).shadow(if(expanded)0.dp else 6.dp,shape).clip(shape)
            .background(fill).combinedClickable(
                role=Role.Button,
                onClick={
                    when {
                        expanded-> change(false)
                        prefs.getBoolean("quick_text",false)->create("text")
                        else->change(true)
                    }
                },
                onLongClick={change(!expanded)},
            ),contentAlignment=Alignment.Center) {
            Icon(KeepIcons.create,label,Modifier.size(34.dp).graphicsLayer { rotationZ=turn },
                tint=if(expanded) theme.onPrimary else theme.onPrimaryContainer)
        }
        }
    }
}

/** Whether the launch lockup already played in this process. */
internal object LaunchLockup { var shown = false }
