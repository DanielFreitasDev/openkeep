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
    drawer: () -> Unit, account: () -> Unit,
) {
    val theme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Action(Icons.Outlined.Menu, R.string.menu, drawer)
        val hint = stringResource(R.string.search)
        if (title != null) {
            Text(title, Modifier.weight(1f), maxLines=1, overflow=TextOverflow.Ellipsis,
                style=MaterialTheme.typography.titleLarge)
            Action(Icons.Outlined.Search, R.string.search, search)
            GridToggle(layout,layoutChange)
        } else {
            Row(
                Modifier.weight(1f).heightIn(min=56.dp)
                    .clip(CircleShape).background(theme.surfaceContainerHigh)
                    .padding(end=4.dp),
                verticalAlignment=Alignment.CenterVertically,
            ) {
                Text(
                    hint, Modifier.weight(1f).clickable(role=Role.Button, onClick=search)
                        .padding(start=20.dp, top=16.dp,bottom=16.dp),
                    color=theme.onSurfaceVariant,
                    maxLines=1, overflow=TextOverflow.Ellipsis,
                    style=MaterialTheme.typography.bodyLarge,
                )
                GridToggle(layout,layoutChange)
                Box {
                    var sorting by remember { mutableStateOf(false) }
                    Action(BoardIcons.sort, R.string.sort) { sorting=true }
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
    Grid(R.string.grid, Icons.Outlined.GridView),
    List(R.string.list, Icons.Outlined.ViewAgenda),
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
    val pinned=chosen.all { it.optBoolean("pinned") }
    val archived=chosen.all { it.optBoolean("archived") }
    Row(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerHigh)
            .padding(horizontal=4.dp).heightIn(min=64.dp),
        verticalAlignment=Alignment.CenterVertically,
    ) {
        Action(Icons.Outlined.Close,R.string.cancel,close)
        Text(chosen.size.toString(),Modifier.weight(1f),style=MaterialTheme.typography.titleLarge,maxLines=1)
        if (trash) {
            Action(BoardIcons.restore,R.string.restore) { mutate("restore") }
            Action(BoardIcons.purge,R.string.purge) { menu("purge") }
        } else {
            Action(ImageVector.vectorResource(if(pinned) R.drawable.editor_pinned else R.drawable.editor_pin),
                if(pinned) R.string.ed_unpin else R.string.ed_pin) { mutate("pin") }
            Action(BoardIcons.addReminder,R.string.ed_reminder) { menu("reminder") }
            Action(Icons.Outlined.Palette,R.string.palette) { menu("palette") }
            if(LocalConfiguration.current.screenWidthDp>=320)
                Action(Icons.AutoMirrored.Outlined.Label,R.string.labels) { menu("labels") }
            if(LocalConfiguration.current.screenWidthDp>=376)
                Action(if(archived) BoardIcons.unarchive else BoardIcons.archive,
                    if(archived) R.string.ed_unarchive else R.string.ed_archive) { mutate("archive") }
            Action(Icons.Outlined.MoreVert,R.string.ed_more) { menu("more") }
        }
    }
}

@Composable
internal fun BoardDrawer(
    labels: List<JSONObject>, section: Int, label: String,
    navigate: (Int,String) -> Unit, menu:(String) -> Unit, sync: () -> Unit,
) {
    val theme=MaterialTheme.colorScheme
    var editing by remember { mutableStateOf(false) }
    ModalDrawerSheet(Modifier.width(320.dp)) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal=12.dp)) {
            Text("OpenKeep", Modifier.padding(horizontal=16.dp,vertical=20.dp),
                style=MaterialTheme.typography.headlineSmall)
            @Composable
            fun row(id:Int, icon:ImageVector, tag:JSONObject?=null,
                click: () -> Unit = {navigate(id,tag?.id.orEmpty())}) {
                val active=section==id && label==tag?.id.orEmpty()
                Row(
                    Modifier.fillMaxWidth().heightIn(min=55.dp).clip(CircleShape)
                        .background(if(active) theme.primaryContainer else Color.Transparent)
                        .clickable(role=Role.Button,onClick=click).semantics { selected=active }
                        .padding(horizontal=16.dp),
                    horizontalArrangement=Arrangement.spacedBy(16.dp),
                    verticalAlignment=Alignment.CenterVertically,
                ) {
                    val ink=if(active) theme.onPrimaryContainer else theme.onSurfaceVariant
                    Icon(icon,null,tint=ink)
                    Text(tag?.optString("name") ?: stringResource(id),Modifier.weight(1f),
                        maxLines=1,overflow=TextOverflow.Ellipsis,color=ink,
                        style=MaterialTheme.typography.labelLarge)
                }
            }
            row(R.string.notes,BoardIcons.bulb)
            row(R.string.reminders,BoardIcons.reminders)
            HorizontalDivider(Modifier.padding(vertical=8.dp))
            if(labels.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().padding(start=16.dp), verticalAlignment=Alignment.CenterVertically){
                    Text(stringResource(R.string.labels),Modifier.weight(1f),style=MaterialTheme.typography.labelLarge)
                    TextButton({editing=!editing}){Text(stringResource(if(editing) R.string.ed_close else R.string.edit_labels))}
                }
            }
            labels.forEach { tag ->
                row(R.string.labels,if(editing) Icons.Outlined.Edit else Icons.AutoMirrored.Outlined.Label,tag) {
                    if(editing) menu("label/"+tag.id) else navigate(R.string.labels,tag.id)
                }
            }
            row(R.string.new_label,Icons.Outlined.Add){menu("newLabel")}
            HorizontalDivider(Modifier.padding(vertical=8.dp))
            row(R.string.archive,BoardIcons.archive)
            row(R.string.trash,BoardIcons.trash)
            row(R.string.settings,Icons.Outlined.Settings){menu("settings")}
            HorizontalDivider(Modifier.padding(vertical=8.dp))
            Text(stringResource(R.string.extras),Modifier.padding(16.dp),style=MaterialTheme.typography.labelLarge)
            row(R.string.templates,Icons.Outlined.Description)
            row(R.string.sync,Icons.Outlined.Refresh,click=sync)
        }
    }
}

@Composable
internal fun BoxScope.CreateMenu(expanded:Boolean, change:(Boolean)->Unit, create:(String)->Unit) {
    val theme=MaterialTheme.colorScheme
    val prefs=Account.prefs(LocalContext.current)
    val size by animateDpAsState(if(expanded)56.dp else 80.dp,spring(.8f,380f),label="Create button")
    val turn by animateFloatAsState(if(expanded)135f else 0f,spring(.8f,380f),label="Create icon")
    val fill by animateColorAsState(if(expanded)theme.primaryContainer else theme.primary,spring(1f,1600f),label="Create color")
    val label=stringResource(if(expanded)R.string.ed_close else R.string.create)
    AnimatedVisibility(expanded, enter=fadeIn(),exit=fadeOut()) {
        Box(Modifier.fillMaxSize().background(theme.scrim.copy(.64f)).clickable { change(false) })
    }
    Column(Modifier.align(Alignment.BottomEnd).padding(start=16.dp,end=16.dp,bottom=16.dp),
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
                    Triple("image",R.string.image,BoardIcons.image),
                    Triple("draw",R.string.draw,BoardIcons.draw),
                    Triple("audio",R.string.audio,BoardIcons.microphone),
                    Triple("list",R.string.checklist,BoardIcons.checklist),
                    Triple("text",R.string.text,BoardIcons.text),
                ).forEach { (kind,name,icon) ->
                    Surface(
                        onClick={change(false);create(kind)},
                        shape=CircleShape, color=theme.primary, contentColor=theme.onPrimary,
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
        val shape=RoundedCornerShape(if(expanded)50 else 25)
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
            Icon(Icons.Outlined.Add,label,Modifier.size(36.dp).graphicsLayer { rotationZ=turn },
                tint=if(expanded) theme.onPrimaryContainer else theme.onPrimary)
        }
    }
}
