package dev.openkeep.android

import android.Manifest
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.text.Html
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import java.io.File
import kotlinx.coroutines.*
import org.json.JSONObject

private val links = Regex("""https?://[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)

@Composable
internal fun LinkPreviews(account: Account, noteId: String, html: String) {
    val context = LocalContext.current
    val urls =
        remember(html) {
            links
                .findAll(Html.fromHtml(html, Html.FROM_HTML_MODE_COMPACT))
                .map { it.value.trimEnd('.', ',', ';', ':', '!', '?') }
                .distinct()
                .take(3)
                .toList()
        }
    urls.forEach { url ->
        key(noteId, url) {
            val prefs =
                context.getSharedPreferences(account.key, android.content.Context.MODE_PRIVATE)
            val hide =
                remember(noteId, url) {
                    "hidden-" + java.util.UUID.nameUUIDFromBytes("$noteId/$url".toByteArray())
                }
            var hidden by remember { mutableStateOf(prefs.getBoolean(hide, false)) }
            if (!hidden) {
                var expanded by remember { mutableStateOf(false) }
                var label by remember { mutableStateOf(Uri.parse(url).host ?: url) }
                LaunchedEffect(url) {
                    delay(800)
                    repeat(3) {
                        val json =
                            withContext(Dispatchers.IO) {
                                runCatching {
                                        JSONObject(
                                            account.request(
                                                "GET",
                                                "/api/link-previews?url=${Uri.encode(url)}",
                                            )
                                        )
                                    }
                                    .getOrNull()
                            } ?: return@LaunchedEffect
                        if (!json.isNull("title")) label = json.getString("title")
                        if (json.optString("status") != "pending") return@LaunchedEffect
                        delay(2200)
                    }
                }
                OutlinedCard(
                    onClick = {
                        runCatching {
                                context.startActivity(
                                    Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                        .addCategory(Intent.CATEGORY_BROWSABLE)
                                )
                            }
                            .onFailure {
                                Toast.makeText(context, R.string.ed_error, Toast.LENGTH_SHORT)
                                    .show()
                            }
                    },
                    modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp).fillMaxWidth(),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f).padding(12.dp)) {
                            Text(
                                label,
                                style = MaterialTheme.typography.titleSmall,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                url,
                                style = MaterialTheme.typography.bodySmall,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Box {
                            EdAction(Icons.Outlined.MoreVert, R.string.ed_more, true) {
                                expanded = true
                            }
                            DropdownMenu(expanded, { expanded = false }) {
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.copy_url)) },
                                    onClick = {
                                        context
                                            .getSystemService(
                                                android.content.ClipboardManager::class.java
                                            )
                                            .setPrimaryClip(
                                                android.content.ClipData.newPlainText("URL", url)
                                            )
                                        expanded = false
                                    },
                                )
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.hide_preview)) },
                                    onClick = {
                                        prefs.edit().putBoolean(hide, true).apply()
                                        expanded = false
                                        hidden = true
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun EditorMedia(
    note: JSONObject,
    account: Account,
    enabled: Boolean,
    menu: Boolean,
    dismiss: () -> Unit,
    launch: String?,
    convert: () -> Unit,
    mixed: () -> Unit,
    append: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val id = note.getString("id")
    val synced = note.rows("attachments")
    var pending by remember { mutableStateOf(emptyList<JSONObject>()) }
    var version by remember { mutableIntStateOf(0) }
    LaunchedEffect(version, synced.joinToString { it.id + it.optString("updatedAt") }) {
        pending =
            withContext(Dispatchers.IO) {
                account.db
                    .uploads()
                    .filter { it.optString("note") == id }
                    .map { queued ->
                        val kind =
                            when (queued.getString("kind")) {
                                "attachments" -> "image"
                                "drawings" -> "drawing"
                                "audio" -> "audio"
                                else -> "file"
                            }
                        queued
                            .put("kind", kind)
                            .put("filename", queued.optString("name"))
                            .put("pending", true)
                    }
            }
    }
    val attachments =
        pending +
            synced.filterNot { media ->
                pending.any { it.id == media.id || it.optString("replace") == media.id } ||
                    synced.any { it.optString("photoAttachmentId") == media.id }
            }
    var recorder by remember { mutableStateOf<MediaRecorder?>(null) }
    var recording by remember { mutableStateOf<File?>(null) }
    val playback = remember { VoicePlayback() }
    var cameraPath by rememberSaveable { mutableStateOf("") }
    var drawing by remember { mutableStateOf<JSONObject?>(null) }
    var replacing by remember { mutableStateOf<String?>(null) }
    var viewer by remember { mutableStateOf<String?>(null) }
    var photo by remember { mutableStateOf<Bitmap?>(null) }
    var remove by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var launched by rememberSaveable { mutableStateOf(false) }
    fun error() = Toast.makeText(context, R.string.ed_error, Toast.LENGTH_LONG).show()
    fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        scope.launch {
            try {
                action()
                version++
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                error()
            } finally {
                busy = false
            }
        }
    }
    fun shareUri(file: File) =
        FileProvider.getUriForFile(context, context.packageName + ".files", file)
    suspend fun attach(
        file: File,
        kind: String,
        mime: String,
        vector: String? = null,
        old: String? = null,
    ) {
        withContext(Dispatchers.IO) {
            require(file.length() > 0)
            account.attach(id, file, kind, mime, vector, old)
            file.delete()
        }
    }
    val take =
        rememberLauncherForActivityResult(TakePicture()) { ok ->
            if (ok) run { attach(File(cameraPath), "attachments", "image/jpeg") }
            else File(cameraPath).delete()
        }
    val pick =
        rememberLauncherForActivityResult(OpenDocument()) { uri ->
            if (uri != null)
                run {
                    val resolver = context.contentResolver
                    withContext(Dispatchers.IO) {
                        val mime = resolver.getType(uri) ?: "application/octet-stream"
                        val name =
                            resolver
                                .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                                ?.use { if (it.moveToFirst()) it.getString(0) else null }
                                ?.substringAfterLast('/')
                                ?.take(180)
                                ?.takeIf { it.isNotBlank() && it !in setOf(".", "..") }
                                ?: "attachment"
                        val kind =
                            when (mime.substringBefore('/')) {
                                "image" -> "attachments"
                                "audio" -> "audio"
                                else -> "files"
                            }
                        val cap =
                            when (kind) {
                                "attachments" -> 10
                                "audio" -> 20
                                else -> 25
                            } * 1024 * 1024
                        val dir =
                            kotlin.io.path
                                .createTempDirectory(context.cacheDir.toPath(), "picker")
                                .toFile()
                        try {
                            val file = File(dir, name)
                            requireNotNull(resolver.openInputStream(uri)).use { input ->
                                file.outputStream().use { output ->
                                    val buffer = ByteArray(65536)
                                    var read = 0
                                    while (true) {
                                        val count = input.read(buffer)
                                        if (count < 0) break
                                        read += count
                                        require(read <= cap)
                                        output.write(buffer, 0, count)
                                    }
                                }
                            }
                            attach(file, kind, mime)
                        } finally {
                            dir.deleteRecursively()
                        }
                    }
                }
        }
    fun finish() {
        val active = recorder ?: return
        recorder = null
        try {
            active.stop()
            recording?.let { run { attach(it, "audio", "audio/mp4") } }
        } catch (_: RuntimeException) {
            error()
        } finally {
            active.release()
        }
    }
    val record =
        rememberLauncherForActivityResult(RequestPermission()) { granted ->
            if (!granted) error()
            else
                run {
                    val file = File.createTempFile("memo", ".m4a", context.cacheDir)
                    @Suppress("DEPRECATION")
                    val device =
                        if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()
                    try {
                        device.setAudioSource(MediaRecorder.AudioSource.MIC)
                        device.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                        device.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                        device.setAudioSamplingRate(44100)
                        device.setAudioEncodingBitRate(96000)
                        device.setOutputFile(file)
                        device.prepare()
                        device.start()
                        recording = file
                        recorder = device
                    } catch (e: Exception) {
                        device.release()
                        throw e
                    }
                }
        }
    val owner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    DisposableEffect(owner) {
        val observer =
            androidx.lifecycle.LifecycleEventObserver { _, event ->
                if (event == androidx.lifecycle.Lifecycle.Event.ON_STOP) {
                    finish()
                    playback.release()
                }
            }
        owner.lifecycle.addObserver(observer)
        onDispose {
            owner.lifecycle.removeObserver(observer)
            recorder?.release()
            playback.release()
        }
    }
    if (recorder != null) {
        var seconds by remember { mutableIntStateOf(0) }
        LaunchedEffect(recorder) {
            while (seconds < 600) {
                delay(1000)
                seconds++
            }
            finish()
        }
        KeepDialog(
            title = stringResource(R.string.ed_record),
            message = "%02d:%02d".format(seconds / 60, seconds % 60),
            confirm = stringResource(R.string.ed_stop),
            act = {},
            decline = null,
            close = ::finish,
        )
    }
    fun open(choice: String) {
        dismiss()
        try {
            when (choice) {
                "camera" -> {
                    val photo = File.createTempFile("photo", ".jpg", context.cacheDir)
                    cameraPath = photo.path
                    take.launch(shareUri(photo))
                }
                "image" -> pick.launch(arrayOf("image/*"))
                "file" -> pick.launch(arrayOf("*/*"))
                "draw" -> {
                    replacing = null
                    photo = null
                    drawing = JSONObject()
                }
                "audio" -> {
                    playback.release()
                    record.launch(Manifest.permission.RECORD_AUDIO)
                }
                "list" -> convert()
                "mixed" -> mixed()
                "ocr" ->
                    run {
                        val words =
                            withContext(Dispatchers.IO) {
                                JSONObject(account.request("POST", "/api/notes/$id/image-text"))
                                    .getJSONArray("images")
                                    .objects()
                                    .joinToString("\n") { it.getString("text") }
                            }
                        if (words.isBlank())
                            Toast.makeText(context, R.string.ed_no_text, Toast.LENGTH_SHORT).show()
                        else append(words)
                    }
            }
        } catch (_: Exception) {
            error()
        }
    }
    LaunchedEffect(launch) {
        if (!launched && enabled && launch != null) {
            launched = true
            open(launch)
        }
    }
    if (menu)
        KeepSheet(dismiss, sheetColor(note)) {
            // Keep's add sheet: Take photo, Add image, Recording, Drawing, Checkboxes; OpenKeep's
            // own actions follow. Rows 48.76 dp, icon at 24 dp, 16 sp label at 72 dp.
            Column(Modifier.verticalScroll(rememberScrollState()).padding(vertical = 8.dp)) {
                @Composable
                fun option(
                    label: Int,
                    name: String,
                    icon: androidx.compose.ui.graphics.vector.ImageVector,
                ) {
                    Row(
                        Modifier.fillMaxWidth()
                            .clickable(enabled = enabled && !busy) { open(name) }
                            .heightIn(min = 48.76.dp)
                            .padding(horizontal = 24.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(24.dp),
                    ) {
                        Icon(icon, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            stringResource(label),
                            style = keepStyle(16f),
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                    }
                }
                option(R.string.ed_photo, "camera", KeepIcons.camera)
                option(R.string.ed_image, "image", KeepIcons.image)
                option(R.string.ed_record, "audio", KeepIcons.audio)
                option(R.string.ed_draw, "draw", KeepIcons.brush)
                val list = note.optString("type") == "list"
                option(
                    if (list) R.string.ed_hide_checks else R.string.ed_checkboxes,
                    "list",
                    if (list) KeepIcons.checkBoxBlank else KeepIcons.checkBox,
                )
                if (!list && note.optString("bodyHtml").isNotBlank())
                    option(R.string.ed_mixed, "mixed", KeepIcons.add)
                option(R.string.ed_file, "file", Icons.Outlined.AttachFile)
                if (synced.any { it.optString("kind") == "image" })
                    option(R.string.ed_ocr, "ocr", Icons.Outlined.TextFields)
            }
        }
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    val images = attachments.filter { it.optString("kind") in setOf("image", "drawing") }
    val imageIds = images.map { it.id }
    val audioIds = attachments.filter { it.optString("kind") == "audio" }.map { it.id }
    LaunchedEffect(audioIds) { if (playback.id !in audioIds) playback.release() }
    if (images.isNotEmpty()) {
        Column(
            Modifier.padding(horizontal = 20.dp).clip(RoundedCornerShape(12.dp)),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            val count =
                when (images.size) {
                    1 -> 1
                    2,
                    4 -> 2
                    else -> 3
                }
            for (row in images.chunked(count)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    for (entry in row) key(entry.id, entry.optString("updatedAt")) {
                        val preview =
                            if (images.size == 1) Modifier.heightIn(min = 64.dp, max = 320.dp)
                            else Modifier.aspectRatio(1f)
                        Box(Modifier.weight(1f).then(preview).clickable { viewer = entry.id }) {
                            AsyncImage(
                                model = account.file(entry.id),
                                contentDescription =
                                    stringResource(
                                        if (entry.optString("kind") == "drawing") R.string.ed_draw
                                        else R.string.image
                                    ),
                                modifier =
                                    if (images.size > 1) Modifier.fillMaxSize()
                                    else Modifier.fillMaxWidth(),
                                contentScale =
                                    if (images.size > 1) ContentScale.Crop else ContentScale.Fit,
                            )
                            if (entry.optBoolean("pending"))
                                Icon(
                                    Icons.Outlined.CloudUpload,
                                    stringResource(R.string.ed_pending),
                                    Modifier.align(Alignment.BottomEnd).padding(8.dp),
                                )
                        }
                    }
                }
            }
        }
    }
    for (entry in attachments.filterNot { it.id in imageIds }) key(entry.id) {
        val attachment = entry.getString("id")
        val kind = entry.optString("kind")
        val file = account.file(attachment)
        val uploaded = !entry.optBoolean("pending")
        if (kind == "audio") {
            VoiceClip(
                file,
                entry,
                playback,
                enabled && uploaded,
                { remove = attachment },
                {
                    run {
                        withContext(Dispatchers.IO) {
                            account.request("POST", "/api/attachments/$attachment/transcript")
                        }
                    }
                },
                ::error,
            )
        } else {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(
                    onClick = {
                        run {
                            val copy =
                                withContext(Dispatchers.IO) {
                                    file.copyTo(
                                        File.createTempFile("view", ".tmp", context.cacheDir),
                                        true,
                                    )
                                }
                            context.startActivity(
                                Intent(Intent.ACTION_VIEW)
                                    .setDataAndType(shareUri(copy), entry.getString("mime"))
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            )
                        }
                    },
                    modifier = Modifier.weight(1f),
                ) {
                    Text(
                        entry.optString("filename"),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (!uploaded) Icon(Icons.Outlined.CloudUpload, stringResource(R.string.ed_pending))
                if (enabled && uploaded)
                    EdAction(Icons.Outlined.Close, R.string.ed_remove) { remove = attachment }
            }
        }
    }
    remove?.let { target ->
        KeepDialog(
            title = stringResource(R.string.ed_delete_attachment),
            confirm = stringResource(R.string.ed_remove),
            act = {
                if (target == playback.id) playback.release()
                run {
                    withContext(Dispatchers.IO) {
                        account.request("DELETE", "/api/attachments/$target")
                    }
                    viewer = null
                }
            },
            close = { remove = null },
        )
    }
    viewer
        ?.takeIf { it in imageIds }
        ?.let { selected ->
            PhotoViewer(
                account,
                images,
                selected,
                enabled && !busy,
                { viewer = null },
                { remove = it.id },
                { item ->
                    run {
                        val edit = item.optString("kind") == "drawing"
                        val data =
                            withContext(Dispatchers.IO) {
                                if (edit)
                                    JSONObject(
                                        account.request(
                                            "GET",
                                            "/api/attachments/${item.id}/drawing",
                                        )
                                    )
                                else obj("photoAttachmentId" to item.id)
                            }
                        photo =
                            if (data.isNull("photoAttachmentId")) null
                            else {
                                withContext(Dispatchers.IO) {
                                    val source = data.getString("photoAttachmentId")
                                    require(
                                        synced.any {
                                            it.id == source && it.optString("kind") == "image"
                                        }
                                    )
                                    decodePhoto(account.file(source))
                                }
                            }
                        if (!edit) {
                            data.put("width", photo!!.width).put("height", photo!!.height)
                        }
                        replacing = if (edit) item.id else null
                        viewer = null
                        drawing = data
                    }
                },
                { item ->
                    run {
                        val copy =
                            withContext(Dispatchers.IO) {
                                sharedCopy(context, account.file(item.id), item.getString("mime"))
                            }
                        context.startActivity(
                            Intent.createChooser(
                                Intent(Intent.ACTION_SEND)
                                    .setType(item.getString("mime"))
                                    .putExtra(Intent.EXTRA_STREAM, copy)
                                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
                                null,
                            )
                        )
                    }
                },
            )
        }
    drawing?.let { initial ->
        EditorDrawing(
            initial,
            photo,
            busy,
            {
                drawing = null
                photo = null
            },
        ) { vector, render ->
            run {
                withContext(Dispatchers.IO) {
                    require(vector.toByteArray().size <= 1024 * 1024)
                    val file = File.createTempFile("canvas", ".png", context.cacheDir)
                    render(file)
                    attach(file, "drawings", "image/png", vector, replacing)
                }
                drawing = null
                photo = null
            }
        }
    }
}

private fun decodePhoto(file: File): Bitmap {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    options.inJustDecodeBounds = false
    while (maxOf(options.outWidth, options.outHeight) / maxOf(options.inSampleSize, 1) > 2560) {
        options.inSampleSize = maxOf(options.inSampleSize, 1) * 2
    }
    return requireNotNull(BitmapFactory.decodeFile(file.path, options))
}

@Composable
private fun PhotoViewer(
    account: Account,
    images: List<JSONObject>,
    selected: String,
    editable: Boolean,
    close: () -> Unit,
    remove: (JSONObject) -> Unit,
    edit: (JSONObject) -> Unit,
    share: (JSONObject) -> Unit,
) {
    val pager =
        rememberPagerState(initialPage = images.indexOfFirst { it.id == selected }) { images.size }
    val scope = rememberCoroutineScope()
    val current = images.getOrNull(pager.currentPage) ?: return
    var zoom by remember(current.id) { mutableFloatStateOf(1f) }
    var offset by remember(current.id) { mutableStateOf(Offset.Zero) }
    val canModify = editable && !current.optBoolean("pending")
    Dialog(
        close,
        properties =
            DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding()) {
                Row(
                    Modifier.fillMaxWidth().height(64.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    EdAction(
                        Icons.AutoMirrored.Outlined.ArrowBack,
                        R.string.ed_back,
                        action = close,
                    )
                    Spacer(Modifier.weight(1f))
                    EdAction(BoardIcons.draw, R.string.ed_edit_drawing, canModify) { edit(current) }
                    EdAction(Icons.Outlined.Share, R.string.share) { share(current) }
                    EdAction(BoardIcons.trash, R.string.ed_remove, canModify) { remove(current) }
                }
                HorizontalPager(
                    pager,
                    Modifier.fillMaxWidth().weight(1f),
                    userScrollEnabled = zoom == 1f,
                    key = { images[it].id },
                ) { index ->
                    val item = images[index]
                    val active = index == pager.currentPage
                    val transform = rememberTransformableState { scale, pan, _ ->
                        if (active) {
                            zoom = (zoom * scale).coerceIn(1f, 8f)
                            offset = if (zoom == 1f) Offset.Zero else offset + pan
                        }
                    }
                    AsyncImage(
                        account.file(item.id),
                        stringResource(R.string.image),
                        Modifier.fillMaxSize()
                            .clipToBounds()
                            .pointerInput(item.id) {
                                detectTapGestures(
                                    onDoubleTap = { point ->
                                        if (zoom == 1f) {
                                            zoom = 2f
                                            offset =
                                                Offset(size.width / 2f, size.height / 2f) - point
                                        } else {
                                            zoom = 1f
                                            offset = Offset.Zero
                                        }
                                    }
                                )
                            }
                            .transformable(transform, canPan = { zoom > 1f })
                            .graphicsLayer {
                                if (active) {
                                    scaleX = zoom
                                    scaleY = zoom
                                    val limitX = size.width * (zoom - 1) / 2
                                    val limitY = size.height * (zoom - 1) / 2
                                    translationX = offset.x.coerceIn(-limitX, limitX)
                                    translationY = offset.y.coerceIn(-limitY, limitY)
                                }
                            },
                    )
                }
                if (images.size > 1)
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        EdAction(
                            Icons.AutoMirrored.Outlined.KeyboardArrowLeft,
                            R.string.ed_preceding,
                            pager.currentPage > 0,
                        ) {
                            scope.launch { pager.animateScrollToPage(pager.currentPage - 1) }
                        }
                        Text((pager.currentPage + 1).toString() + " / " + images.size)
                        EdAction(
                            Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                            R.string.ed_following,
                            pager.currentPage < images.lastIndex,
                        ) {
                            scope.launch { pager.animateScrollToPage(pager.currentPage + 1) }
                        }
                    }
            }
        }
    }
}

private class VoicePlayback {
    private var player: MediaPlayer? = null
    var id by mutableStateOf<String?>(null)
        private set

    var playing by mutableStateOf(false)
        private set

    var ready by mutableStateOf(false)
        private set

    fun release() {
        player?.release()
        player = null
        id = null
        playing = false
        ready = false
    }

    fun position() = if (ready) player?.currentPosition ?: 0 else 0

    fun toggle(target: String, file: File, error: () -> Unit) {
        try {
            if (target == id) {
                if (!ready) return
                if (playing) player?.pause() else player?.start()
                playing = !playing
                return
            }
            release()
            id = target
            val audio = MediaPlayer()
            player = audio
            audio.setOnCompletionListener { if (it === player) release() }
            audio.setOnErrorListener { source, _, _ ->
                if (source === player) {
                    release()
                    error()
                }
                true
            }
            audio.setOnPreparedListener {
                if (it === player) {
                    ready = true
                    it.start()
                    playing = true
                }
            }
            audio.setDataSource(file.path)
            audio.prepareAsync()
        } catch (_: Exception) {
            release()
            error()
        }
    }
}

@Composable
private fun VoiceClip(
    file: File,
    entry: JSONObject,
    playback: VoicePlayback,
    editable: Boolean,
    remove: () -> Unit,
    transcribe: () -> Unit,
    error: () -> Unit,
) {
    val duration by
        produceState(0, file, entry.optString("updatedAt")) {
            value =
                withContext(Dispatchers.IO) {
                    runCatching {
                            val metadata = MediaMetadataRetriever()
                            try {
                                metadata.setDataSource(file.path)
                                metadata
                                    .extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                                    ?.toIntOrNull() ?: 0
                            } finally {
                                metadata.release()
                            }
                        }
                        .getOrDefault(0)
                }
        }
    val active = playback.id == entry.id
    val playing = active && playback.playing
    var elapsed by remember { mutableIntStateOf(0) }
    LaunchedEffect(playing, active) {
        if (!active) elapsed = 0
        while (playing) {
            elapsed = playback.position()
            delay(100)
        }
    }
    val seconds = (if (active) elapsed else duration) / 1000
    Column(Modifier.fillMaxWidth().padding(start = 20.dp, end = 14.dp, bottom = 8.dp)) {
        Row(
            Modifier.fillMaxWidth()
                .heightIn(min = 56.dp)
                .background(
                    MaterialTheme.colorScheme.surfaceContainerHighest,
                    RoundedCornerShape(16.dp),
                ),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            EdAction(
                if (playing) Icons.Outlined.Pause else Icons.Outlined.PlayArrow,
                if (playing) R.string.ed_pause else R.string.ed_audio,
                !active || playback.ready,
            ) {
                playback.toggle(entry.id, file, error)
            }
            LinearProgressIndicator(
                progress = { (elapsed.toFloat() / maxOf(1, duration)).coerceIn(0f, 1f) },
                modifier = Modifier.weight(1f).padding(horizontal = 4.dp),
            )
            Text("%d:%02d".format(seconds / 60, seconds % 60), Modifier.padding(horizontal = 4.dp))
            if (entry.optBoolean("pending"))
                Icon(Icons.Outlined.CloudUpload, stringResource(R.string.ed_pending))
            if (editable) EdAction(BoardIcons.trash, R.string.ed_remove, action = remove)
        }
        if (!entry.isNull("text")) Text(entry.getString("text"))
        if (editable && entry.optString("textStatus") != "pending")
            TextButton(transcribe) { Text(stringResource(R.string.ed_transcript)) }
    }
}
