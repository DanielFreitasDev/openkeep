package dev.openkeep.android

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import coil.compose.AsyncImage
import java.time.*
import java.time.format.*
import org.json.JSONObject

@Composable
internal fun Tile(
    account:Account, n:JSONObject, chosen:Boolean, labels:List<JSONObject>,
    showPin:Boolean,compact:Boolean,click:()->Unit,hold:()->Unit,
) {
    val theme=MaterialTheme.colorScheme
    val shape=RoundedCornerShape(12.dp)
    val title=n.optString("title")
    val text=remember(n){n.plain()}
    val items=n.rows("items")
    val attachments=n.rows("attachments")
    val hidden=attachments.mapNotNull { if(it.isNull("photoAttachmentId")) null else it.optString("photoAttachmentId") }
    val photos=attachments.filter { it.optString("kind") in listOf("image","drawing") && it.id !in hidden }
    val fill=noteColor(n)
    val width by animateDpAsState(if(chosen) 3.dp else 1.dp,spring(1f,1600f),label="Selection width")
    val stroke by animateColorAsState(when {
        chosen->theme.primary
        n.optString("color","default")!="default"->fill
        else->theme.outlineVariant
    },spring(1f,1600f),label="Selection stroke")
    val bodyColor = theme.onSurface.copy(alpha = if (theme.surface.luminance()>.5f) .71f else 1f)
    Box(
        Modifier.noteCard(n.id).fillMaxWidth().heightIn(min=36.dp).clip(shape).background(fill)
            .border(width,stroke,shape).combinedClickable(onClick=click,onLongClick=hold)
            .semantics {selected=chosen},
    ) {
        Column {
            if(!compact) photos.chunked(3).forEach { row ->
                Row(horizontalArrangement=Arrangement.spacedBy(2.dp)) {
                    for (photo in row) {
                        val ratio = photo.optInt("width").coerceAtLeast(1).toFloat() /
                            photo.optInt("height").coerceAtLeast(1)
                        AsyncImage(
                            account.file(photo.id), stringResource(R.string.image),
                            Modifier.weight(ratio.coerceIn(.5f,2f)).heightIn(max=280.dp)
                                .aspectRatio(if(row.size==1)ratio.coerceIn(.5f,3f) else ratio.coerceIn(.5f,2f)),
                            contentScale=ContentScale.Crop,
                        )
                    }
                }
            }
            Box(Modifier.fillMaxWidth()) {
                Box(Modifier.matchParentSize()){ Background(n) }
                val tags=labels.filter {it.id in n.ids()}
                val voices=attachments.count {it.optString("kind")=="audio"}
                val people=n.rows("collaborators").filter {it.optString("email")!=account.email}
                val reminder=n.optJSONObject("reminder")
                val metadata=tags.isNotEmpty() || voices!=0 || people.isNotEmpty() || reminder!=null
                if(compact) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=10.dp),
                        verticalAlignment=Alignment.CenterVertically,
                        horizontalArrangement=Arrangement.spacedBy(12.dp)
                    ){
                        Column(Modifier.weight(1f)) {
                            if(title.isNotBlank()) Text(title,style=MaterialTheme.typography.titleMedium,
                                maxLines=1, overflow=TextOverflow.Ellipsis)
                            val preview = when {
                                n.optBoolean("locked")->stringResource(R.string.locked)
                                text.isNotEmpty()->text
                                items.isNotEmpty()->items.take(4).joinToString {it.optString("text")}
                                voices>0->stringResource(R.string.audio)
                                title.isEmpty()&&photos.isEmpty()->stringResource(R.string.untitled)
                                else->""
                            }
                            if(preview.isNotEmpty()) Text(preview,style=MaterialTheme.typography.bodyMedium,
                                color=bodyColor,maxLines=1,overflow=TextOverflow.Ellipsis)
                        }
                        photos.firstOrNull()?.let { photo->
                            AsyncImage(account.file(photo.id),stringResource(R.string.image),
                                Modifier.size(40.dp).clip(RoundedCornerShape(6.dp)),contentScale=ContentScale.Crop)
                        }
                    }
                } else if(photos.isEmpty()||title.isNotEmpty()||text.isNotEmpty()||items.isNotEmpty()||metadata) {
                    Column(Modifier.fillMaxWidth().padding(dimensionResource(R.dimen.board_padding)),
                        verticalArrangement=Arrangement.spacedBy(8.dp)) {
                        if(title.isNotEmpty()) Text(
                            title,style=KeepType.cardTitle,maxLines=2,overflow=TextOverflow.Ellipsis,
                        )
                        if(n.optBoolean("locked")) Text(stringResource(R.string.locked))
                        else if(text.isNotEmpty()||items.isNotEmpty()) {
                            NotePreview(text,items,bodyColor,fill)
                        } else if(title.isEmpty() && photos.isEmpty() && voices==0) {
                            // Keep leaves an empty card blank and only speaks its emptiness.
                            val file=attachments.firstOrNull()?.optString("filename")
                            val empty=stringResource(R.string.untitled)
                            if(file!=null) Text(file,style=MaterialTheme.typography.bodyMedium,color=bodyColor)
                            else Spacer(Modifier.semantics {contentDescription=empty})
                        }
                        if(metadata) NoteMetadata(tags,voices,people,reminder,n.optString("color","default")!="default")
                    }
                }
            }
        }
        if(showPin && n.optBoolean("pinned")) {
            Box(Modifier.align(Alignment.TopEnd).padding(4.dp).size(18.dp).background(fill,CircleShape),
                contentAlignment=Alignment.Center){
                Icon(painterResource(R.drawable.editor_pinned),stringResource(R.string.pinned),Modifier.size(15.dp))
            }
        }
    }
}

@Composable
private fun NotePreview(text:String,items:List<JSONObject>,ink:Color,fill:Color) {
    val style=KeepType.cardBody.copy(color=ink,lineBreak=LineBreak.Simple)
    val checked=items.count {it.optBoolean("checked")}
    val rows=if(checked==items.size)items else items.filterNot{it.optBoolean("checked")}
    val limit=with(LocalDensity.current){184.dp.roundToPx()}
    var clipped by remember{mutableStateOf(false)}
    Box(Modifier.heightIn(max=184.dp).clipToBounds()) {
        Column(Modifier.fillMaxWidth().wrapContentHeight(Alignment.Top,unbounded=true)
            .onSizeChanged { clipped=it.height>limit }) {
            if(text.isNotEmpty()) KeepText(text,style,KeepType.cardBodyPitch,maxLines=12,overflow=TextOverflow.Ellipsis)
            val iconSize=with(LocalDensity.current){11.sp.toDp()}
            val gap=with(LocalDensity.current){4.sp.toDp()}
            rows.take(10).forEach { item ->
                val done=item.optBoolean("checked")
                Row(Modifier.padding(start=if(item.optInt("indent")==1)16.dp else 0.dp),
                    horizontalArrangement=Arrangement.spacedBy(gap)) {
                    Box(Modifier.padding(top=gap).size(iconSize)
                        .border(iconSize/9,ink,RoundedCornerShape(iconSize/9))) {
                        if(done) Icon(BoardIcons.checklist,null,Modifier.requiredSize(iconSize*1.33f).align(Alignment.Center),tint=ink)
                    }
                    KeepText(item.optString("text"),style,KeepType.cardBodyPitch,maxLines=3,
                        overflow=TextOverflow.Ellipsis,
                        textDecoration=if(done)TextDecoration.LineThrough else null)
                }
            }
            if(rows.size>10) Text("…",style=style)
            if(checked>0 && checked<items.size) Text(
                pluralStringResource(R.plurals.board_checked_count,checked,checked),
                Modifier.padding(start=4.dp,top=8.4.dp,end=4.dp),
                style=MaterialTheme.typography.bodySmall,color=ink,
            )
        }
        if(clipped) Box(Modifier.fillMaxWidth().height(60.dp).align(Alignment.BottomCenter)
            .background(Brush.verticalGradient(listOf(Color.Transparent,fill))))
    }
}

@Composable
private fun NoteMetadata(tags:List<JSONObject>,voices:Int,people:List<JSONObject>,reminder:JSONObject?,colored:Boolean) {
    val theme=MaterialTheme.colorScheme
    // Measured on the reference: surfaceContainerHighest on a default note, a light veil of
    // white over the note's own color otherwise.
    val dark=theme.surface.luminance()<.5f
    val chipColor=when {
        !colored->theme.surfaceContainerHighest
        dark->Color.White.copy(alpha=.145f)
        else->Color.White.copy(alpha=.58f)
    }
    @Composable
    fun chip(label:String, icon:ImageVector?=null){
        Row(Modifier.background(chipColor,RoundedCornerShape(8.dp)).padding(horizontal=8.dp,vertical=4.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(3.dp)){
            if(icon!=null) Icon(icon,null,Modifier.size(15.dp))
            Text(label,style=KeepType.chip,maxLines=1,overflow=TextOverflow.Ellipsis)
        }
    }
    FlowRow(Modifier.padding(top=0.4.dp),horizontalArrangement=Arrangement.spacedBy(4.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
        if(reminder!=null) {
            val time=Instant.parse(reminder.getString("remindAt")).atZone(ZoneId.systemDefault())
            chip(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.SHORT).format(time),BoardIcons.reminders)
        }
        if(voices>0) chip(stringResource(R.string.audio),BoardIcons.microphone)
        tags.forEach {chip(it.getString("name"))}
        people.forEach { person ->
            val email=person.optString("email")
            Box(Modifier.size(24.dp).background(theme.secondaryContainer,CircleShape).semantics {contentDescription=email},
                contentAlignment=Alignment.Center){
                Text(email.take(1).uppercase(),style=MaterialTheme.typography.labelMedium,color=theme.onSecondaryContainer)
            }
        }
    }
}
