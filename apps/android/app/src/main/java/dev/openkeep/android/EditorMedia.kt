package dev.openkeep.android

import android.Manifest
import android.content.Intent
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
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
    var player by remember { mutableStateOf<MediaPlayer?>(null) }
    var playing by remember { mutableStateOf("") }
    var cameraPath by rememberSaveable { mutableStateOf("") }
    var drawing by remember { mutableStateOf<JSONObject?>(null) }
    var replacing by remember { mutableStateOf<String?>(null) }
    var viewer by remember { mutableStateOf<File?>(null) }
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
                    player?.release()
                    player = null
                    playing = ""
                }
            }
        owner.lifecycle.addObserver(observer)
        onDispose {
            owner.lifecycle.removeObserver(observer)
            recorder?.release()
            player?.release()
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
        AlertDialog(
            onDismissRequest = { finish() },
            title = { Text(stringResource(R.string.ed_record)) },
            text = { Text("%02d:%02d".format(seconds / 60, seconds % 60)) },
            confirmButton = {
                TextButton(onClick = { finish() }) { Text(stringResource(R.string.ed_stop)) }
            },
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
                    drawing = JSONObject()
                }
                "audio" -> record.launch(Manifest.permission.RECORD_AUDIO)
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
        ModalBottomSheet(onDismissRequest = dismiss) {
            @Composable
            fun option(
                icon: androidx.compose.ui.graphics.vector.ImageVector,
                text: Int,
                name: String,
            ) {
                ListItem(
                    headlineContent = { Text(stringResource(text)) },
                    leadingContent = { Icon(icon, null) },
                    modifier = Modifier.clickable(enabled = !busy) { open(name) },
                )
            }
            option(Icons.Outlined.PhotoCamera, R.string.ed_photo, "camera")
            option(Icons.Outlined.Image, R.string.ed_image, "image")
            option(Icons.Outlined.Brush, R.string.ed_draw, "draw")
            option(Icons.Outlined.Mic, R.string.ed_record, "audio")
            val list = note.optString("type") == "list"
            ListItem(
                headlineContent = {
                    Text(
                        stringResource(
                            if (list) R.string.ed_hide_checks else R.string.ed_checkboxes
                        )
                    )
                },
                leadingContent = {
                    Icon(
                        painterResource(
                            if (list) R.drawable.editor_unchecked else R.drawable.editor_checked
                        ),
                        null,
                    )
                },
                modifier = Modifier.clickable(enabled = !busy) { open("list") },
            )
            if (!list && note.optString("bodyHtml").isNotBlank())
                option(Icons.Outlined.Add, R.string.ed_mixed, "mixed")
            option(Icons.Outlined.AttachFile, R.string.ed_file, "file")
            if (synced.any { it.optString("kind") == "image" })
                option(Icons.Outlined.TextFields, R.string.ed_ocr, "ocr")
        }
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    for (entry in attachments) {
        val attachment = entry.getString("id")
        val kind = entry.optString("kind")
        val file = account.file(attachment)
        val uploaded = !entry.optBoolean("pending")
        Column(Modifier.padding(horizontal = 20.dp)) {
            if (kind == "drawing" || kind == "image") {
                AsyncImage(
                    model = file,
                    contentDescription = stringResource(R.string.ed_image),
                    modifier =
                        Modifier.fillMaxWidth().heightIn(min = 64.dp, max = 320.dp).clickable {
                            viewer = file
                        },
                )
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                when (kind) {
                    "file" ->
                        TextButton(
                            onClick = {
                                run {
                                    val copy =
                                        withContext(Dispatchers.IO) {
                                            file.copyTo(
                                                File.createTempFile(
                                                    "view",
                                                    ".tmp",
                                                    context.cacheDir,
                                                ),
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
                    "audio" -> {
                        EdAction(
                            if (playing == attachment) Icons.Outlined.Stop
                            else Icons.Outlined.PlayArrow,
                            if (playing == attachment) R.string.ed_stop else R.string.ed_audio,
                        ) {
                            run {
                                player?.release()
                                player = null
                                if (playing == attachment) playing = ""
                                else {
                                    playing = attachment
                                    player =
                                        MediaPlayer().also { audio ->
                                            audio.setOnCompletionListener { playing = "" }
                                            audio.setOnErrorListener { _, _, _ ->
                                                playing = ""
                                                error()
                                                true
                                            }
                                            audio.setOnPreparedListener { it.start() }
                                            audio.setDataSource(file.path)
                                            audio.prepareAsync()
                                        }
                                }
                            }
                        }
                        if (enabled && uploaded)
                            TextButton(
                                onClick = {
                                    run {
                                        withContext(Dispatchers.IO) {
                                            account.request(
                                                "POST",
                                                "/api/attachments/$attachment/transcript",
                                            )
                                        }
                                    }
                                }
                            ) {
                                Text(stringResource(R.string.ed_transcript))
                            }
                    }
                    "drawing" ->
                        if (enabled && uploaded && entry.isNull("photoAttachmentId")) {
                            EdAction(Icons.Outlined.Brush, R.string.ed_edit_drawing) {
                                run {
                                    replacing = attachment
                                    drawing =
                                        withContext(Dispatchers.IO) {
                                            JSONObject(
                                                account.request(
                                                    "GET",
                                                    "/api/attachments/$attachment/drawing",
                                                )
                                            )
                                        }
                                }
                            }
                        }
                }
                Spacer(Modifier.weight(1f))
                if (!uploaded) Icon(Icons.Outlined.CloudUpload, stringResource(R.string.ed_pending))
                if (enabled && uploaded)
                    EdAction(Icons.Outlined.Close, R.string.ed_remove) { remove = attachment }
            }
            if (kind == "audio" && !entry.isNull("text")) Text(entry.getString("text"))
        }
    }
    remove?.let { target ->
        AlertDialog(
            onDismissRequest = { remove = null },
            title = { Text(stringResource(R.string.ed_delete_attachment)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        remove = null
                        run {
                            withContext(Dispatchers.IO) {
                                account.request("DELETE", "/api/attachments/$target")
                            }
                        }
                    }
                ) {
                    Text(stringResource(R.string.ed_remove))
                }
            },
            dismissButton = {
                TextButton(onClick = { remove = null }) { Text(stringResource(R.string.ed_cancel)) }
            },
        )
    }
    viewer?.let { file ->
        Dialog({ viewer = null }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            var zoom by remember { mutableFloatStateOf(1f) }
            var offset by remember { mutableStateOf(Offset.Zero) }
            Box(Modifier.fillMaxSize().background(Color.Black)) {
                AsyncImage(
                    file,
                    stringResource(R.string.ed_image),
                    Modifier.fillMaxSize()
                        .transformable(
                            rememberTransformableState { scale, pan, _ ->
                                zoom = (zoom * scale).coerceIn(1f, 8f)
                                offset = if (zoom == 1f) Offset.Zero else offset + pan
                            }
                        )
                        .graphicsLayer(
                            scaleX = zoom,
                            scaleY = zoom,
                            translationX = offset.x,
                            translationY = offset.y,
                        ),
                )
                CompositionLocalProvider(LocalContentColor provides Color.White) {
                    EdAction(Icons.Outlined.Close, R.string.ed_close) { viewer = null }
                }
            }
        }
    }
    drawing?.let { initial ->
        EditorDrawing(initial, busy, { drawing = null }) { vector, render ->
            run {
                withContext(Dispatchers.IO) {
                    require(vector.toByteArray().size <= 1024 * 1024)
                    val file = File.createTempFile("canvas", ".png", context.cacheDir)
                    render(file)
                    attach(file, "drawings", "image/png", vector, replacing)
                }
                drawing = null
            }
        }
    }
}
