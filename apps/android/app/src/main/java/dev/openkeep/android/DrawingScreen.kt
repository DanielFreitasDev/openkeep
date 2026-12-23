package dev.openkeep.android

import android.animation.ObjectAnimator
import android.app.AlertDialog as PlainDialog
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.Typeface
import android.net.Uri
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.animation.AnimationUtils
import android.widget.TextView
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.children
import androidx.core.view.doOnAttach
import androidx.core.view.doOnLayout
import androidx.core.view.isGone
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import org.json.JSONObject

/** What somebody has to answer before something happens to a drawing. */
internal enum class DrawingAsk {
    Grid,
    Clear,
    Delete,
}

/** How much more fits in a drawing. */
internal enum class DrawingRoom {
    Enough,
    Little,
    None;

    companion object {
        /** The most bytes of a drawing that the server takes, without its picture. */
        private const val BYTES_MAX = 1024 * 1024

        /** The parts of what fits from which on Keep warns, and takes no more ink. */
        private const val LITTLE = .8f
        private const val NONE = .95f

        /** What is left with this many [strokes], which are so many [bytes] all together. */
        fun of(strokes: Int, bytes: Int): DrawingRoom {
            val part = maxOf(bytes.toFloat() / BYTES_MAX, strokes.toFloat() / STROKES_MAX)
            return if (part > NONE) None else if (part > LITTLE) Little else Enough
        }
    }
}

/** A drawing that is open over its note. It outlives its screen, which goes as the device turns. */
internal class OpenDrawing(
    val tools: InkTools,
    /** The attachment it is; null until it is kept for the first time. */
    var id: String? = null,
    /** Whether it begins with an empty page, which waits for a screen to take its size from. */
    val blank: Boolean = false,
) {
    /** What is on the page, once that has been read. */
    var drawing by mutableStateOf<Drawing?>(null)

    /** The photo under the ink. */
    var photo: Bitmap? = null

    /** The part of the page that shows. */
    var camera: Camera? = null

    var asking by mutableStateOf<DrawingAsk?>(null)

    /** The grid that is picked out in the dialog. */
    var grid = Grid.None

    var room by mutableStateOf(DrawingRoom.Enough)

    /** What the note has so far of this drawing, or of the photo that it is on. */
    var entry: JSONObject? = null

    /** The attachment as it was when it was last kept. */
    var kept: JSONObject? = null

    /** The version that the note had before that. */
    var before: String? = null

    /** Whether somebody has left it. It stays open until it is kept, but takes no more ink. */
    var left = false

    /**
     * Tells whether a note with these attachments shows what became of the drawing, which closes
     * then. Null for as long as that is not settled.
     */
    var outcome by mutableStateOf<((List<JSONObject>) -> Boolean)?>(null)

    /** What to do once it has closed. */
    var then: () -> Unit = {}
}

/** The screen of the drawing that is [open]: Keep's, made of the same views. */
internal class DrawingScreen(
    private val look: BoardContext,
    private val open: OpenDrawing,
    private val media: EditorMedia,
) {
    val root: View = LayoutInflater.from(look).inflate(R.layout.drawing, null)
    private val toolbar: MaterialToolbar = root.findViewById(R.id.drawing_toolbar)
    private val canvas: DrawingCanvas = root.findViewById(R.id.drawing_canvas)
    private val scrim: View = root.findViewById(R.id.drawing_scrim)
    private val sheet: InkSheet = root.findViewById(R.id.drawing_sheet)
    private val notices: ViewGroup = root.findViewById(R.id.drawing_notices)

    /** The drawing on screen. */
    private var drawing: Drawing? = null
    private var loading: Snackbar? = null

    init {
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            inset(insets)
            insets
        }
        root.doOnAttach { ViewCompat.getRootWindowInsets(it)?.let(::inset) }
        toolbar.setNavigationOnClickListener { media.leaveDrawing() }
        toolbar.setOnMenuItemClickListener {
            choose(it.itemId)
            true
        }
        sheet.begin(
            open.tools,
            object : InkSheet.Events {
                override fun chosen() {
                    if (open.tools.tool != Tool.Select) drawing?.chooseNone()
                }

                override fun clear() {
                    open.asking = DrawingAsk.Clear
                }

                override fun chooseNone() {
                    drawing?.chooseNone()
                }
            },
        )
        canvas.touched = sheet::close
        update()
        root.doOnLayout { it.post(::show) }
    }

    /** Makes room for the bars of the system, but not for a keyboard: nobody types here. */
    private fun inset(insets: WindowInsetsCompat) {
        val bars = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        val edges = insets.getInsets(bars)
        root.findViewById<View>(R.id.drawing_bar).setPadding(edges.left, edges.top, edges.right, 0)
        canvas.updateLayoutParams<ViewGroup.MarginLayoutParams> {
            leftMargin = edges.left
            rightMargin = edges.right
        }
        sheet.updatePadding(bottom = edges.bottom)
    }

    /** Shows the drawing, as soon as both that and the size of the screen are known. */
    fun show() {
        if (drawing != null || root.width == 0) return
        val bar = look.obtainStyledAttributes(intArrayOf(android.R.attr.actionBarSize))
        val height = root.height - bar.getDimension(0, 0f)
        bar.recycle()
        val now = open.drawing ?: if (open.blank) blankPage(height) else return
        open.drawing = now
        drawing = now
        now.fit(height / root.width)
        now.changed = ::update
        now.longer = ::tellOfLength
        loading?.dismiss()
        canvas.show(open)
        update()
        val time = look.resources.getInteger(android.R.integer.config_shortAnimTime).toLong()
        scrim.animate().alpha(0f).setDuration(time).withEndAction { scrim.isGone = true }
        allow(open.room != DrawingRoom.None)
    }

    /** A page as large as this screen, of which [height] px are for it. */
    private fun blankPage(height: Float): Drawing {
        val density = look.resources.displayMetrics.density
        val width = (root.width / density).roundToInt()
        return Drawing(DrawingPage.new(width, (height / density).roundToInt(), root.width))
    }

    /** Says that the drawing is on its way. */
    fun await() {
        loading = Snackbar.make(notices, R.string.draw_loading, Snackbar.LENGTH_INDEFINITE)
        loading?.show()
    }

    /** Has the tools slide in, or takes them away when the drawing takes no [more]. */
    fun allow(more: Boolean) {
        if (drawing == null || sheet.isVisible == more) return
        sheet.isInvisible = !more
        if (!more) return
        sheet.translationY = sheet.height.toFloat()
        ObjectAnimator.ofFloat(sheet, View.TRANSLATION_Y, 0f).run {
            duration = 250
            startDelay = 100
            interpolator =
                AnimationUtils.loadInterpolator(look, android.R.interpolator.decelerate_quint)
            start()
        }
    }

    private fun update() {
        canvas.refresh()
        val drawing = drawing
        sheet.chose(drawing != null && drawing.chosen.isNotEmpty())
        val menu = toolbar.menu
        for ((step, possible) in
            listOf(
                R.id.drawing_undo to (drawing?.canUndo == true),
                R.id.drawing_redo to (drawing?.canRedo == true),
            )) {
            val item = menu.findItem(step)
            item.isEnabled = possible
            item.icon?.alpha = if (possible) 255 else FAINT
        }
        val plain = drawing == null || drawing.page.grid == Grid.None
        val change = if (plain) R.string.grid_show else R.string.grid_change
        menu.findItem(R.id.drawing_grid).setTitle(change)
    }

    /** The page has got longer than [before]. The first time of all, this also says why. */
    private fun tellOfLength(before: Int) {
        val page = checkNotNull(drawing).page
        val pixels = (page.height - before) * canvas.width / page.width
        val text =
            when {
                page.isLongest && pixels > 5 -> R.string.draw_longest
                !page.isLongest && pixels > 25 -> R.string.draw_resized
                else -> return
            }
        root.findViewById<TextView>(R.id.drawing_said).setText(text)
        if (open.tools.explained) return
        open.tools.explained = true
        tell(R.string.draw_longer)
    }

    fun tell(@StringRes text: Int, @StringRes action: Int? = null, act: () -> Unit = {}) {
        val bar = Snackbar.make(notices, text, NOTICE_MS)
        if (action != null) bar.setAction(action) { act() }
        bar.show()
    }

    private fun choose(item: Int) {
        when (item) {
            R.id.drawing_undo -> step(back = true)
            R.id.drawing_redo -> step(back = false)
            R.id.drawing_grid -> {
                open.grid = drawing?.page?.grid ?: return
                open.asking = DrawingAsk.Grid
            }
            R.id.drawing_words -> {
                val problem = look.unreadable(open.entry)
                if (problem == null) media.leaveDrawing(read = true) else tell(problem)
            }
            R.id.drawing_copy -> media.handDrawing(::copy)
            R.id.drawing_send ->
                media.handDrawing { picture, _ -> look.sendPicture(picture, R.string.draw_send) }
            R.id.drawing_delete -> open.asking = DrawingAsk.Delete
        }
    }

    private fun copy(picture: Uri, mime: String) {
        if (!look.clip(picture, mime))
            Snackbar.make(notices, R.string.photo_copied, Snackbar.LENGTH_SHORT)
                .setAnchorView(sheet)
                .show()
    }

    private fun step(back: Boolean) {
        canvas.stop()
        drawing?.run { if (back) undo() else redo() }
    }

    /** Carries out what a keyboard asks for. The note under the drawing is not to hear of it. */
    fun press(event: KeyEvent): Boolean {
        when (event.keyCode) {
            KeyEvent.KEYCODE_ESCAPE -> media.leaveDrawing()
            KeyEvent.KEYCODE_Z -> if (event.isCtrlPressed) step(back = !event.isShiftPressed)
            KeyEvent.KEYCODE_Y -> if (event.isCtrlPressed) step(back = false)
            else -> return event.isPrintingKey
        }
        return true
    }

    /** The drawing goes on without this screen. */
    fun leave() {
        canvas.stop()
        drawing?.changed = {}
        drawing?.longer = {}
    }

    /** Asks what the paper is to be printed with. */
    fun askForGrid(): Dialog {
        val view = LayoutInflater.from(look).inflate(R.layout.drawing_grids, null)
        val choices =
            mapOf(
                Grid.Squares to R.id.grid_squares,
                Grid.Dots to R.id.grid_dots,
                Grid.Rules to R.id.grid_rules,
                Grid.None to R.id.grid_none,
            )
        fun mark() {
            for ((grid, id) in choices) view.findViewById<View>(id).isSelected = grid == open.grid
        }
        mark()
        for ((grid, id) in choices) view.findViewById<View>(id).setOnClickListener {
            open.grid = grid
            mark()
        }
        return MaterialAlertDialogBuilder(look)
            .setTitle(R.string.grid_show)
            .setView(view)
            .setPositiveButton(R.string.grid_accept) { _, _ -> drawing?.print(open.grid) }
            .setNegativeButton(R.string.cancel, null)
            .create()
    }

    /** Asks whether to take all of the ink away. In Keep this is a dialog of the system's kind. */
    fun askToClear(): Dialog =
        PlainDialog.Builder(look)
            .setMessage(R.string.ink_clear_message)
            .setPositiveButton(R.string.ink_clear_all) { _, _ -> drawing?.clear() }
            .setNegativeButton(R.string.cancel, null)
            .create()
            .apply {
                create()
                // The one line that Keep leaves in the system's own letters.
                findViewById<SansText>(android.R.id.message)?.wear(Typeface.DEFAULT)
            }

    private companion object {
        /** How strong the arrows are when there is no step to take. */
        const val FAINT = 76
    }
}

/** A [view] that is under something else, out of reach for the keyboard and a screen reader. */
private class Covered(private val view: ViewGroup) {
    private val focusability = view.descendantFocusability
    private val importance = view.importantForAccessibility

    init {
        view.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
        view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    fun uncover() {
        view.descendantFocusability = focusability
        view.importantForAccessibility = importance
    }
}

/** Shows the drawing that is [open] in [host], over the note that has [entry] of it so far. */
@Composable
internal fun ShowDrawing(
    open: OpenDrawing,
    media: EditorMedia,
    entry: JSONObject?,
    look: BoardContext,
    host: ViewGroup,
) {
    val activity = checkNotNull(LocalActivity.current)
    val screen = remember(open) { DrawingScreen(look, open, media) }
    SideEffect { open.entry = entry }
    DisposableEffect(screen) {
        val covered = host.children.filterIsInstance<ViewGroup>().map(::Covered).toList()
        Typing.stop(host)
        host.findFocus()?.clearFocus()
        host.addView(screen.root)
        val shortcuts = (activity as? MainActivity)?.shortcuts
        shortcuts?.drawing = screen::press
        onDispose {
            shortcuts?.drawing = null
            screen.leave()
            host.removeView(screen.root)
            covered.forEach(Covered::uncover)
        }
    }
    val ready = open.drawing != null
    LaunchedEffect(screen, ready) {
        if (ready) {
            screen.show()
            while (true) {
                delay(KEEP_EVERY_MS)
                media.keepDrawing()
            }
        } else if (!open.blank) {
            delay(PATIENCE_MS)
            screen.await()
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        if (!activity.isChangingConfigurations) media.keepDrawing(tells = true)
    }
    LaunchedEffect(screen, open.room) {
        screen.allow(open.room != DrawingRoom.None)
        when (open.room) {
            DrawingRoom.Enough -> {}
            DrawingRoom.Little ->
                screen.tell(R.string.draw_nearly_full, R.string.draw_another, media::drawAnother)
            DrawingRoom.None ->
                screen.tell(R.string.draw_full, R.string.draw_another, media::drawAnother)
        }
    }
    BackHandler { media.leaveDrawing() }

    val done = { open.asking = null }
    when (open.asking) {
        null -> {}
        DrawingAsk.Grid -> ShowDialog(remember { screen.askForGrid() }, done)
        DrawingAsk.Clear -> ShowDialog(remember { screen.askToClear() }, done)
        DrawingAsk.Delete ->
            KeepDialog(
                title = null,
                message = stringResource(R.string.photo_delete),
                confirm = stringResource(R.string.delete),
                act = media::deleteDrawing,
                close = done,
            )
    }
}

/** A drawing is kept this often while somebody is at it. */
private const val KEEP_EVERY_MS = 10_000L

/** Nobody hears that a drawing is being read before this has passed. */
private const val PATIENCE_MS = 500L
