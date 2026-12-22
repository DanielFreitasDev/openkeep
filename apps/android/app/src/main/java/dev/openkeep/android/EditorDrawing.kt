package dev.openkeep.android

import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.FileProvider
import java.io.File
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

internal data class Stroke(
    val tool: String,
    val color: String,
    val size: Float,
    val points: List<Offset>,
) {
    fun encode() =
        obj(
            "tool" to tool,
            "color" to color,
            "size" to size,
            "points" to
                JSONArray().apply {
                    points.forEach {
                        put(it.x.toDouble())
                        put(it.y.toDouble())
                    }
                },
        )

    fun paint(canvas: Canvas, selected: Boolean) {
        val brush =
            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color =
                    if (selected) 0xff4285f4.toInt()
                    else android.graphics.Color.parseColor(this@Stroke.color)
                strokeWidth = size
                strokeCap = if (tool == "highlighter") Paint.Cap.SQUARE else Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
                style = Paint.Style.STROKE
                alpha =
                    when (tool) {
                        "highlighter" -> 88
                        "marker" -> 195
                        else -> 255
                    }
            }
        val first = points.first()
        if (points.size == 1) canvas.drawPoint(first.x, first.y, brush)
        else {
            val path = Path()
            path.moveTo(first.x, first.y)
            for (i in 1 until points.size) path.lineTo(points[i].x, points[i].y)
            canvas.drawPath(path, brush)
        }
    }

    fun contains(point: Offset): Boolean {
        val radius = size / 2 + 20
        if ((point - points.first()).getDistance() < radius) return true
        for (i in 1 until points.size) {
            val a = points[i - 1]
            val edge = points[i] - a
            val distance = edge.getDistanceSquared()
            if (distance == 0f) continue
            val d = point - a
            val t = ((d.x * edge.x + d.y * edge.y) / distance).coerceIn(0f, 1f)
            if ((d - edge * t).getDistance() < radius) return true
        }
        return false
    }
}

internal fun decodeStroke(value: JSONObject): Stroke {
    val points = value.getJSONArray("points")
    return Stroke(
        value.getString("tool"),
        value.getString("color"),
        value.getDouble("size").toFloat(),
        List(points.length() / 2) {
            Offset(points.getDouble(2 * it).toFloat(), points.getDouble(2 * it + 1).toFloat())
        },
    )
}

internal data class Page(val background: String, val strokes: List<Stroke>) {
    fun draw(canvas: Canvas, width: Int, height: Int, selected: Int = -1, photo: Bitmap? = null) {
        canvas.drawColor(android.graphics.Color.WHITE)
        val brush =
            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = 0xffccd0d5.toInt()
                strokeWidth = 2f
            }
        if (photo != null) {
            canvas.drawBitmap(photo, null, android.graphics.Rect(0, 0, width, height), Paint(Paint.FILTER_BITMAP_FLAG))
        } else if (background != "none") {
            for (y in 64 until height step 64) {
                if (background == "dots") {
                    for (x in 64 until width step 64) canvas.drawCircle(
                        x.toFloat(),
                        y.toFloat(),
                        3f,
                        brush,
                    )
                } else canvas.drawLine(0f, y.toFloat(), width.toFloat(), y.toFloat(), brush)
            }
            if (background == "squares")
                for (x in 64 until width step 64) canvas.drawLine(
                    x.toFloat(),
                    0f,
                    x.toFloat(),
                    height.toFloat(),
                    brush,
                )
        }
        strokes.forEachIndexed { i, stroke -> stroke.paint(canvas, i == selected) }
    }
}

@Composable
internal fun EditorDrawing(
    data: JSONObject,
    photo: Bitmap?,
    busy: Boolean,
    close: () -> Unit,
    save: (String, (File) -> Unit) -> Unit,
) {
    val width = data.optInt("width", 1080)
    val height = data.optInt("height", 1540)
    val original = remember {
        Page(data.optString("background", "none"), data.rows("strokes").map(::decodeStroke))
    }
    var page by remember { mutableStateOf(original) }
    var selected by remember { mutableIntStateOf(-1) }
    val undo = remember { mutableStateListOf<Page>() }
    val redo = remember { mutableStateListOf<Page>() }
    var size by remember { mutableFloatStateOf(6f) }
    var color by remember { mutableStateOf("#202124") }
    var tool by remember { mutableStateOf("pen") }
    var showSizes by remember { mutableStateOf(false) }
    var discard by remember { mutableStateOf(false) }
    val backgrounds = listOf("none", "squares", "dots", "rules")
    fun back() {
        if (!busy && page == original) close() else if (!busy) discard = true
    }
    fun checkpoint(before: Page) {
        if (page == before) return
        if (undo.size == 60) undo.removeAt(0)
        undo.add(before)
        redo.clear()
    }
    val context = LocalContext.current
    val resources = androidx.compose.ui.platform.LocalResources.current
    val scope = rememberCoroutineScope()
    var sharing by remember { mutableStateOf(false) }
    var actions by remember { mutableStateOf(false) }
    fun render(snapshot: Page, file: File) {
        val scale = minOf(1f, 2560f / maxOf(width, height))
        val bitmap =
            Bitmap.createBitmap(
                (width * scale).toInt().coerceAtLeast(1),
                (height * scale).toInt().coerceAtLeast(1),
                Bitmap.Config.ARGB_8888,
            )
        try {
            val canvas = Canvas(bitmap)
            canvas.scale(scale, scale)
            snapshot.draw(canvas, width, height, photo = photo)
            file.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
        } finally {
            bitmap.recycle()
        }
    }
    fun share(clipboard: Boolean) {
        actions = false
        if (sharing) return
        sharing = true
        val snapshot = page
        scope.launch {
            try {
                val file =
                    withContext(Dispatchers.IO) {
                        val directory = File(context.cacheDir, "shared-drawings").apply { mkdirs() }
                        directory
                            .listFiles()
                            ?.filter { it.lastModified() < System.currentTimeMillis() - 86400000L }
                            ?.forEach { it.delete() }
                        File.createTempFile("drawing-", ".png", directory).also {
                            render(snapshot, it)
                        }
                    }
                val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
                val clip =
                    ClipData.newUri(
                        context.contentResolver,
                        resources.getString(R.string.ed_draw),
                        uri,
                    )
                if (clipboard)
                    context
                        .getSystemService(android.content.ClipboardManager::class.java)
                        .setPrimaryClip(clip)
                else
                    context.startActivity(
                        Intent.createChooser(
                            Intent(Intent.ACTION_SEND).apply {
                                type = "image/png"
                                clipData = clip
                                putExtra(Intent.EXTRA_STREAM, uri)
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            },
                            null,
                        )
                    )
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                android.widget.Toast.makeText(
                        context,
                        R.string.ed_error,
                        android.widget.Toast.LENGTH_SHORT,
                    )
                    .show()
            } finally {
                sharing = false
            }
        }
    }
    fun export() {
        val snapshot = page
        val vector =
            obj(
                "version" to 1,
                "width" to width,
                "height" to height,
                "background" to snapshot.background,
                "strokes" to JSONArray(snapshot.strokes.map { it.encode() }),
            )
        if (photo != null) vector.put("photoAttachmentId", data.getString("photoAttachmentId"))
        save(vector.toString()) { file -> render(snapshot, file) }
    }
    Dialog(::back, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding()) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    EdAction(Icons.AutoMirrored.Outlined.ArrowBack, R.string.ed_back, !busy, ::back)
                    EdAction(
                        Icons.AutoMirrored.Outlined.Undo,
                        R.string.ed_undo,
                        undo.isNotEmpty() && !busy,
                    ) {
                        selected = -1
                        redo.add(page)
                        page = undo.removeAt(undo.lastIndex)
                    }
                    EdAction(
                        Icons.AutoMirrored.Outlined.Redo,
                        R.string.ed_redo,
                        redo.isNotEmpty() && !busy,
                    ) {
                        selected = -1
                        undo.add(page)
                        page = redo.removeAt(redo.lastIndex)
                    }
                    if (photo == null) EdAction(Icons.Outlined.GridOn, R.string.ed_grid, !busy) {
                        val before = page
                        page =
                            page.copy(
                                background =
                                    backgrounds[
                                        (backgrounds.indexOf(page.background) + 1) %
                                            backgrounds.size]
                            )
                        checkpoint(before)
                    }
                    Box {
                        EdAction(Icons.Outlined.MoreVert, R.string.ed_more, !sharing && !busy) {
                            actions = true
                        }
                        DropdownMenu(actions, { actions = false }) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.copy_image)) },
                                onClick = { share(true) },
                            )
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.share)) },
                                onClick = { share(false) },
                            )
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    TextButton(::export, enabled = !busy && page != original) {
                        Text(stringResource(R.string.ed_save))
                    }
                }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                val desc = stringResource(R.string.ed_draw)
                Box(
                    Modifier.weight(1f)
                        .fillMaxWidth()
                        .background(MaterialTheme.colorScheme.surfaceVariant),
                    contentAlignment = Alignment.Center,
                ) {
                    Canvas(
                        Modifier.aspectRatio(width.toFloat() / height)
                            .semantics { contentDescription = desc }
                            .pointerInput(tool, color, size, busy) {
                                if (busy) return@pointerInput
                                val scale = width / this.size.width.toFloat()
                                awaitEachGesture {
                                    val down = awaitFirstDown()
                                    down.consume()
                                    val before = page
                                    var last = down.position * scale
                                    val ink = mutableListOf<Offset>()
                                    selected =
                                        if (tool == "select")
                                            page.strokes.indexOfLast { it.contains(last) }
                                        else -1
                                    fun applyPoint(point: Offset) {
                                        when (tool) {
                                            "eraser" ->
                                                page =
                                                    page.copy(
                                                        strokes =
                                                            page.strokes.filterNot {
                                                                it.contains(point)
                                                            }
                                                    )
                                            "select" ->
                                                if (selected in before.strokes.indices) {
                                                    page =
                                                        before.copy(
                                                            strokes =
                                                                before.strokes.mapIndexed {
                                                                    index,
                                                                    stroke ->
                                                                    if (index != selected) stroke
                                                                    else
                                                                        stroke.copy(
                                                                            points =
                                                                                stroke.points.map {
                                                                                    it + point -
                                                                                        down
                                                                                            .position *
                                                                                            scale
                                                                                }
                                                                        )
                                                                }
                                                        )
                                                }
                                            else ->
                                                if (
                                                    before.strokes.size < 2000 && ink.size < 10000
                                                ) {
                                                    ink.add(point)
                                                    page =
                                                        before.copy(
                                                            strokes =
                                                                before.strokes +
                                                                    Stroke(
                                                                        tool,
                                                                        color,
                                                                        size,
                                                                        ink.toList(),
                                                                    )
                                                        )
                                                }
                                        }
                                        last = point
                                    }
                                    applyPoint(last)
                                    while (true) {
                                        val change =
                                            awaitPointerEvent().changes.firstOrNull {
                                                it.id == down.id
                                            } ?: break
                                        if (!change.pressed) break
                                        val current = change.position * scale
                                        if ((current - last).getDistance() >= 1.5f)
                                            applyPoint(current)
                                        change.consume()
                                    }
                                    checkpoint(before)
                                }
                            }
                    ) {
                        val canvas = drawContext.canvas.nativeCanvas
                        canvas.save()
                        val scale = this.size.width / width
                        canvas.scale(scale, scale)
                        canvas.clipRect(0, 0, width, height)
                        page.draw(canvas, width, height, selected, photo)
                        canvas.restore()
                    }
                }
                if (showSizes) {
                    val sizeLabel = stringResource(R.string.ed_size)
                    Slider(
                        size,
                        { size = it },
                        valueRange = 1f..100f,
                        modifier =
                            Modifier.padding(horizontal = 24.dp).semantics {
                                contentDescription = sizeLabel
                            },
                    )
                }
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    for (hex in
                        listOf(
                            "#202124",
                            "#D93025",
                            "#FA7B17",
                            "#F9AB00",
                            "#188038",
                            "#1967D2",
                            "#8430CE",
                            "#FFFFFF",
                        )) {
                        val label = stringResource(R.string.ed_ink)
                        IconButton(
                            { color = hex },
                            modifier = Modifier.semantics { contentDescription = "$label $hex" },
                        ) {
                            Box(
                                Modifier.size(28.dp)
                                    .background(
                                        Color(android.graphics.Color.parseColor(hex)),
                                        CircleShape,
                                    )
                                    .border(
                                        if (hex == color) 3.dp else 1.dp,
                                        MaterialTheme.colorScheme.outline,
                                        CircleShape,
                                    )
                            )
                        }
                    }
                }
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                    @Composable
                    fun control(
                        name: String,
                        icon: androidx.compose.ui.graphics.vector.ImageVector,
                        label: Int,
                        width: Float,
                    ) {
                        IconToggleButton(
                            tool == name,
                            {
                                tool = name
                                selected = -1
                                size = width
                            },
                        ) {
                            Icon(icon, stringResource(label))
                        }
                    }
                    control("select", Icons.Outlined.SelectAll, R.string.ed_select, 5f)
                    control("eraser", Icons.Outlined.AutoFixHigh, R.string.ed_eraser, 24f)
                    control("pen", Icons.Outlined.Create, R.string.ed_pen, 6f)
                    control("marker", Icons.Outlined.Brush, R.string.ed_marker, 18f)
                    control("highlighter", Icons.Outlined.BorderColor, R.string.ed_highlighter, 52f)
                    EdAction(Icons.Outlined.LineWeight, R.string.ed_size) { showSizes = !showSizes }
                }
            }
        }
        if (discard)
            KeepAlertDialog(
                onDismissRequest = { discard = false },
                title = { Text(stringResource(R.string.ed_discard)) },
                confirmButton = { DialogButton(close) { Text(stringResource(R.string.ed_remove)) } },
                dismissButton = {
                    DialogButton({ discard = false }) { Text(stringResource(R.string.ed_cancel)) }
                },
            )
    }
}
