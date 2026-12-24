package dev.openkeep.android

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.provider.OpenableColumns
import android.view.View
import android.view.ViewGroup
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.OpenDocument
import androidx.annotation.WorkerThread
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.core.graphics.scale
import androidx.core.view.ContentInfoCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import java.io.File
import java.io.IOException
import kotlin.io.path.createTempDirectory
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * What is being done with the pictures, recordings and files of an open note. It outlives the
 * screen, which goes when the device is turned.
 */
internal class EditorMedia(
    private val account: Account,
    private val scope: CoroutineScope,
    val note: String,
) {
    private val context = account.context
    private val turns = Mutex()

    private var unsaid: String? = null

    /** Tells the user something, as soon as there is a screen to do so on. */
    var say: ((String) -> Unit)? = null
        set(value) {
            field = value
            unsaid?.let(::tell)
        }

    val player = VoicePlayer { tell(context.getString(R.string.ed_error)) }

    /** How many seconds each recording takes. */
    var lengths by mutableStateOf(emptyMap<String, Int>())
        private set

    /** Whether something is under way that nothing else can go along with. */
    var busy by mutableStateOf(false)
        private set

    /** The picture whose words the note is to take over, once the server has read them. */
    var reading by mutableStateOf<String?>(null)

    /** What somebody wants removed and has to confirm. */
    var leaving by mutableStateOf<String?>(null)
        private set

    /** The drawing that is open over the note. */
    var drawing by mutableStateOf<OpenDrawing?>(null)
        private set

    /** Asks for something of this kind to add, wherever that comes from. */
    var add: (String) -> Unit = {}

    /** Opens a picture. */
    var view: (JSONObject) -> Unit = {}

    private fun tell(text: String) {
        unsaid = if (say == null) text else null
        say?.invoke(text)
    }

    fun file(entry: JSONObject) = account.file(entry)

    /** Finds out how long the recordings of the [note] are. */
    suspend fun measure(note: JSONObject) {
        val recordings = note.rows("attachments").filter { it.optString("kind") == "audio" }
        val seconds =
            withContext(Dispatchers.IO) {
                recordings.associate { it.id to (lengths[it.id] ?: VoicePlayer.seconds(file(it))) }
            }
        lengths = seconds.filterValues { it > 0 }
    }

    /** Does something that takes a while and says when that failed. */
    private fun launch(action: suspend () -> Unit) =
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: PictureTooLarge) {
                tell(context.getString(e.reason, e.most))
            } catch (_: Exception) {
                // Besides the network and the storage, any app that a file comes from may fail.
                tell(context.getString(R.string.ed_error))
            }
        }

    /** Does something unless another such thing is still under way. */
    fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        launch(action).invokeOnCompletion { busy = false }
    }

    suspend fun request(method: String, path: String): String =
        withContext(Dispatchers.IO) { account.request(method, path) }

    /** Adds something to the note, once whatever was added before it is there. */
    private fun bring(action: suspend () -> Unit) = launch {
        turns.withLock { withContext(Dispatchers.IO) { action() } }
    }

    /** Waits until all that is being added is there. */
    suspend fun settle() = turns.withLock {}

    /** Adds what was [found] unless the note has no [room] for it. */
    fun add(found: Brought, room: Int) {
        when (found) {
            is Brought.Photo -> addPhoto(found.file, room)
            is Brought.Pictures -> addPictures(found.uris, room)
            is Brought.Recording -> addRecording(found.file)
        }
    }

    /**
     * Adds the pictures at [uris] unless the note has no [room] for all of them. Of several, those
     * that cannot be read are left out without a word, as in Keep.
     */
    fun addPictures(uris: List<Uri>, room: Int) = bring {
        copyPictures(uris, room) { if (uris.size == 1) throw it }
    }

    /**
     * Adds the pictures in [content] unless the note has no [room] for all of them. They can only
     * be read as long as [content] is there.
     */
    fun paste(content: ContentInfoCompat, room: Int) {
        bring {
            val uris = List(content.clip.itemCount) { content.clip.getItemAt(it).uri }
            var failed = false
            copyPictures(uris, room) { failed = true }
            if (failed)
                withContext(Dispatchers.Main) {
                    Toast.makeText(context, R.string.ed_paste_failed, Toast.LENGTH_SHORT).show()
                }
        }
    }

    /** Has [failed] decide on each of the pictures at [uris] that cannot be read. */
    private fun copyPictures(uris: List<Uri>, room: Int, failed: (Exception) -> Unit) {
        val folder = createTempDirectory(context.cacheDir.toPath(), "pictures").toFile()
        try {
            val pictures =
                uris.mapIndexedNotNull { index, uri ->
                    val file = File(folder, "$index")
                    try {
                        file to context.copyPicture(uri, file)
                    } catch (e: Exception) {
                        failed(e)
                        null
                    }
                }
            if (pictures.size > room) tell(context.getString(R.string.ed_media_full))
            else {
                for ((file, mime) in pictures) account.attach(note, file, "attachments", mime)
                account.announce()
            }
        } finally {
            folder.deleteRecursively()
        }
    }

    /** Adds what the camera or the microphone left in [file]. */
    private fun addPhoto(file: File, room: Int) {
        addPictures(listOf(Uri.fromFile(file)), room).invokeOnCompletion { file.delete() }
    }

    private fun addRecording(file: File) {
        bring {
                account.attach(note, file, "audio", "audio/mp4")
                account.announce()
            }
            .invokeOnCompletion { file.delete() }
    }

    /** Adds a document that somebody picked: as a picture or a recording, if it is one. */
    fun addFile(uri: Uri) {
        val mime = context.contentResolver.getType(uri) ?: "application/octet-stream"
        if (mime.startsWith("image/")) {
            addPictures(listOf(uri), 1)
            return
        }
        val (kind, megabytes) = if (mime.startsWith("audio/")) "audio" to 20 else "files" to 25
        bring {
            val folder = createTempDirectory(context.cacheDir.toPath(), "picker").toFile()
            try {
                val file = File(folder, nameOf(uri))
                (context.contentResolver.openInputStream(uri) ?: throw IOException()).use {
                    file.outputStream().use(it::copyTo)
                }
                require(file.length() in 1..megabytes * 1024L * 1024)
                account.attach(note, file, kind, mime)
                account.announce()
            } finally {
                folder.deleteRecursively()
            }
        }
    }

    private fun nameOf(uri: Uri): String {
        val name =
            context.contentResolver
                .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }
        val safe = name.orEmpty().substringAfterLast('/').take(180)
        return if (safe.isBlank() || safe == "." || safe == "..") "attachment" else safe
    }

    /** Asks whether to remove the attachment [id], or no longer does. */
    fun askToRemove(id: String?) {
        leaving = id
    }

    fun remove(entry: JSONObject) {
        if (entry.id == player.id) player.release()
        launch {
            withContext(Dispatchers.IO) {
                // With the photo, if it is a drawing on one.
                account.detach(note, listOfNotNull(entry.id, entry.photo))
                account.announce()
            }
        }
    }

    /** Has the finger on [view] take a picture along. */
    fun drag(view: View, picture: JSONObject) = launch {
        val mime = picture.optString("mime")
        val copy = withContext(Dispatchers.IO) { sharedCopy(context, file(picture), mime) }
        view.drag(copy, mime)
    }

    /** Has another app open a copy of a file. */
    fun openFile(from: Context, entry: JSONObject) = run {
        val copy =
            withContext(Dispatchers.IO) {
                file(entry).copyTo(File.createTempFile("view", ".tmp", context.cacheDir), true)
            }
        val open =
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(context.share(copy), entry.optString("mime"))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (open.resolveActivity(context.packageManager) == null) throw IOException()
        from.startActivity(open)
    }

    /** Opens an empty page to draw on. */
    fun draw() {
        drawing = OpenDrawing(InkTools(context), blank = true)
    }

    /** Opens a drawing again, or a picture to draw on. */
    fun draw(entry: JSONObject) {
        val again = entry.optString("kind") == "drawing"
        val open = OpenDrawing(InkTools(context), entry.id.takeIf { again })
        drawing = open
        scope.launch {
            val problem = withContext(Dispatchers.IO) { open.read(entry, again) } ?: return@launch
            if (drawing === open) drawing = null
            tell(context.getString(problem))
        }
    }

    /** Reads the drawing or the picture [entry]. Answers what went wrong, if anything. */
    @WorkerThread
    private fun OpenDrawing.read(entry: JSONObject, again: Boolean): Int? {
        val page =
            if (!again) null
            else
                runCatching { DrawingPage.decode(account.strokes(entry)) }
                    .getOrElse {
                        return R.string.draw_missing
                    }
        val under = if (page == null) entry.id else page.photo
        val picture =
            under?.let { id ->
                val most = PICTURE_SIDE_MAX
                runCatching { readPicture(account.file(id), most)?.within(most) }.getOrNull()
                    ?: return R.string.draw_unsuitable
            }
        photo = picture
        // It takes a while to work out how the strokes look, and the screen should not wait for it.
        page?.strokes?.forEach { it.shape }
        val pixels = context.resources.displayMetrics.widthPixels
        drawing =
            Drawing(
                page
                    ?: checkNotNull(picture).run {
                        DrawingPage.new(width, height, pixels, photo = entry.id)
                    }
            )
        return null
    }

    /** Keeps the open drawing as it is now. The note only shows that once somebody [tells] it. */
    fun keepDrawing(tells: Boolean = false) {
        val open = drawing ?: return
        if (open.left) return
        launch {
            keep(open)
            if (tells && open.kept != null) account.announce()
        }
    }

    private suspend fun keep(open: OpenDrawing) =
        turns.withLock {
            val drawing = open.drawing ?: return
            val page = drawing.page
            val screenful = drawing.screenful
            if (drawing.isEmpty || !drawing.isNew) return
            open.before = open.entry?.optString("updatedAt")
            withContext(Dispatchers.IO) {
                val strokes = page.encode()
                val (file, mime) = paint(page, open.photo, screenful)
                open.kept = account.attach(note, file, "drawings", mime, strokes, open.id)
                val bytes = strokes.toString().toByteArray().size
                open.room = DrawingRoom.of(page.strokes.size, bytes)
            }
            open.id = open.kept?.id
            drawing.keep(page, screenful)
        }

    /** The picture that stands for a page on its note, and of which type it is. */
    @WorkerThread
    private fun paint(page: DrawingPage, photo: Bitmap?, screenful: Float): Pair<File, String> {
        val scale =
            if (photo != null) photo.width.toFloat() / page.width
            else context.resources.displayMetrics.density
        val picture = InkPainter.picture(page, photo, page.excerpt(screenful), scale)
        val file = File.createTempFile("drawing", null, context.cacheDir)
        val format = if (photo != null) Bitmap.CompressFormat.JPEG else Bitmap.CompressFormat.PNG
        file.outputStream().use { picture.compress(format, 90, it) }
        picture.recycle()
        return file to if (photo != null) "image/jpeg" else "image/png"
    }

    /** Has [use] do something with a copy of the open drawing that other apps can read. */
    fun handDrawing(use: (Uri, String) -> Unit) = run {
        val open = drawing ?: return@run
        val now = open.drawing ?: return@run
        val (copy, mime) =
            withContext(Dispatchers.IO) {
                val (file, mime) = paint(now.page, open.photo, now.screenful)
                sharedCopy(context, file, mime).also { file.delete() } to mime
            }
        use(copy, mime)
    }

    /**
     * Leaves the open drawing. It closes, and [then] follows, as soon as the note shows what became
     * of it. With [read] the note goes on to take over the words in the photo.
     */
    fun leaveDrawing(read: Boolean = false, then: () -> Unit = {}) = leave { open ->
        val drawing = open.drawing
        val photo = drawing?.page?.photo
        open.then = {
            if (read) reading = open.id ?: photo
            then()
        }
        if (drawing?.isEmpty == true) {
            if (photo == null) tell(context.getString(R.string.draw_empty))
            // Without its ink, a drawing on a photo is that photo again.
            listOfNotNull(open.id)
        } else {
            keep(open)
            emptyList()
        }
    }

    /** Leaves the open drawing and has the note forget it, along with the photo it is on. */
    fun deleteDrawing() = leave { listOfNotNull(it.id, it.drawing?.page?.photo) }

    fun drawAnother() = leaveDrawing { add("draw") }

    /** Closes the open drawing after [settle], which answers what the note is to lose. */
    private fun leave(settle: suspend (OpenDrawing) -> List<String>) {
        val open = drawing?.takeIf { !it.left } ?: return
        open.left = true
        launch {
            try {
                val gone = settle(open)
                // It may have been about to be kept.
                turns.withLock { withContext(Dispatchers.IO) { account.detach(note, gone) } }
                val kept = open.kept
                if (kept != null || gone.isNotEmpty()) account.announce()
                open.outcome = { entries ->
                    entries.none { it.id in gone } &&
                        (kept == null ||
                            kept.id in gone ||
                            entries.any { it.shows(kept, open.before) })
                }
            } catch (e: Exception) {
                // It is still open, with all that is on it.
                open.left = false
                throw e
            }
        }
    }

    fun closeDrawing() {
        val then = drawing?.then
        drawing = null
        then?.invoke()
    }
}

/** This picture, made smaller if one of its sides is longer than [side]. */
private fun Bitmap.within(side: Int): Bitmap {
    val part = side.toFloat() / maxOf(width, height)
    val fitting =
        if (part >= 1) this else scale((width * part).roundToInt(), (height * part).roundToInt())
    // Smooth also when the whole of it shows on a small screen.
    fitting.setHasMipMap(true)
    return fitting
}

/** How many more pictures, recordings and files fit in the note. */
internal fun JSONObject.room(): Int {
    val entries = rows("attachments")
    // A drawing on a photo is two of them.
    return MEDIA_MAX - entries.size - entries.count { it.photo != null }
}

/** The dialogs and the other apps that the [media] of an open note go through. */
@Composable
internal fun MediaScreens(
    media: EditorMedia,
    note: JSONObject,
    editable: Boolean,
    start: Start?,
    toggleList: () -> Unit,
    mix: () -> Unit,
    append: (String) -> Boolean,
    say: (Int) -> Unit,
    notices: Notices,
    look: BoardContext,
    over: ViewGroup,
) {
    val context = LocalContext.current
    val entries = note.rows("attachments")
    LaunchedEffect(entries.map { it.id }) { media.measure(note) }
    val sources = rememberSources(notices, inEditor = true) { media.add(it, note.room()) }
    val pickFile =
        rememberLauncherForActivityResult(OpenDocument()) { uri ->
            if (uri != null) media.addFile(uri)
        }
    val gallery =
        rememberLauncherForActivityResult(ViewPictures()) { answer ->
            val (act, id) = answer ?: return@rememberLauncherForActivityResult
            val picture = entries.find { it.id == id } ?: return@rememberLauncherForActivityResult
            when (act) {
                PictureAct.Delete -> media.remove(picture)
                PictureAct.Draw -> media.draw(picture)
                PictureAct.Read -> media.reading = id
            }
        }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { media.player.release() }
    fun take(words: String) =
        say(
            when {
                words.isBlank() -> R.string.ed_no_text
                append(words) -> R.string.photo_read
                else -> R.string.ed_note_full
            }
        )
    val read = entries.find { it.id == media.reading }
    LaunchedEffect(read?.id, read?.reading) {
        when (read?.reading) {
            Reading.Done -> take(read.words)
            Reading.Failed -> say(R.string.photo_unread)
            Reading.Pending,
            null -> return@LaunchedEffect
        }
        media.reading = null
    }
    fun add(choice: String) {
        val holds = choice in setOf("camera", "image", "file", "draw", "audio")
        if (holds && note.room() <= 0) return say(R.string.ed_media_full)
        when (choice) {
            "camera" -> sources.takePhoto()
            "image" -> sources.pickPictures()
            "file" -> pickFile.launch(arrayOf("*/*"))
            "draw" -> media.draw()
            "audio" -> {
                media.player.release()
                sources.record()
            }
            "list" -> toggleList()
            "mixed" -> mix()
            "ocr" ->
                media.run {
                    val words =
                        JSONObject(media.request("POST", "/api/notes/${note.id}/image-text"))
                            .rows("images")
                            .joinToString("\n") { it.optString("text") }
                    take(words)
                }
            "transcript" ->
                media.run {
                    // The words come with a sync, once the server is done with them.
                    for (entry in entries.filter { it.optString("kind") == "audio" }) media.request(
                        "POST",
                        "/api/attachments/${entry.id}/transcript",
                    )
                }
        }
    }
    SideEffect {
        media.add = ::add
        media.view = { picture ->
            // What was drawn on an empty page opens on that page.
            val drawn = picture.optString("kind") == "drawing" && picture.photo == null
            if (!drawn) gallery.launch(ViewPictures.From(note.id, picture.id, editable))
            else if (editable) media.draw(picture)
        }
    }
    var started by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(start) {
        if (started || !editable || start != Start.Drawing) return@LaunchedEffect
        started = true
        media.draw()
    }
    entries
        .find { it.id == media.leaving }
        ?.let { entry ->
            val voice = entry.optString("kind") == "audio"
            val question = if (voice) R.string.ed_delete_voice else R.string.ed_delete_attachment
            KeepDialog(
                title = null,
                message = stringResource(question),
                confirm = stringResource(if (voice) R.string.delete else R.string.ed_remove),
                act = { media.remove(entry) },
                close = { media.askToRemove(null) },
            )
        }
    media.drawing?.let { open ->
        val id = open.id ?: open.drawing?.page?.photo
        ShowDrawing(open, media, entries.find { it.id == id }, look, over)
        val outcome = open.outcome
        LaunchedEffect(outcome, entries) {
            if (outcome == null) return@LaunchedEffect
            // Should the note never get there, nobody has to wait for it.
            if (!outcome(entries)) delay(OUTCOME_MS)
            media.closeDrawing()
        }
    }
}

/** The longest that a drawing waits for its note before it closes. */
private const val OUTCOME_MS = 3000L
