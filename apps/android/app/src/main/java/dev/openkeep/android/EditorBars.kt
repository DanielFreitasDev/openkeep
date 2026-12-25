package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.util.AttributeSet
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MenuItem
import android.view.MotionEvent
import android.view.View
import android.widget.HorizontalScrollView
import androidx.annotation.DrawableRes
import androidx.annotation.IdRes
import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.isVisible
import com.google.android.material.R.attr.colorSurfaceContainer
import com.google.android.material.R.attr.colorSurfaceContainerHigh
import com.google.android.material.R.attr.colorSurfaceContainerHighest
import com.google.android.material.appbar.AppBarLayout
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import com.google.android.material.shape.MaterialShapeDrawable

/** What Keep fills the buttons with on a note with each background, by day and by night. */
private val buttonsOnArt =
    mapOf(
        "groceries" to (0xffeae0b9 to 0xff425f91),
        "food" to (0xffffede7 to 0xff4b636b),
        "music" to (0xffcee3f1 to 0xff4a6366),
        "travel" to (0xffc1e8ff to 0xff3b608f),
        "recipes" to (0xfffed4c0 to 0xff914b47),
        "notes" to (0xfffce186 to 0xff304578),
        "places" to (0xffffede5 to 0xff713344),
        "video" to (0xffffddba to 0xff525a92),
        "celebration" to (0xfffda49c to 0xff473f77),
    )

/** And on a note of each color. */
private val buttonsOnColor =
    mapOf(
        "coral" to (0xfffda49c to 0xff8f4a54),
        "peach" to (0xffffb693 to 0xff8f4c37),
        "sand" to (0xffeee58c to 0xff683d00),
        "mint" to (0xffc4efac to 0xff006656),
        "sage" to (0xff83d5c5 to 0xff004f50),
        "fog" to (0xffe0f4ff to 0xff004d61),
        "storm" to (0xffbee9ff to 0xff004b6f),
        "dusk" to (0xfff4d8ff to 0xff583a6f),
        "blossom" to (0xffffede8 to 0xff8b4b66),
        "clay" to (0xffdfdacc to 0xff6e5d40),
        "chalk" to (0xffd7dadf to 0xff3e4758),
    )

/** The bars of an open note: its actions at the top, and at the bottom what to write with. */
@SuppressLint("ClickableViewAccessibility")
internal class EditorBars(private val screen: EditorView) {
    private val look = screen.look
    private val draft = screen.draft
    private val toolbar: MaterialToolbar = screen.root.findViewById(R.id.editor_toolbar)
    private val top: AppBarLayout = screen.root.findViewById(R.id.editor_bar)
    private val bottom: View = screen.root.findViewById(R.id.editor_tools)
    private val controls: View = bottom.findViewById(R.id.editor_controls)
    private val formats: View = bottom.findViewById(R.id.editor_formats)

    private val pin = action(R.string.ed_pin, R.drawable.board_pin, screen::pin)
    private val reminder =
        action(R.string.ed_reminder, R.drawable.board_add_alert) { screen.events.turn("reminder") }
    private val share =
        action(R.string.ed_collaborator, R.drawable.editor_person) { screen.events.turn("collab") }
    private val archive =
        action(R.string.ed_archive, R.drawable.board_archive) { screen.events.mutate("archive") }

    private val add = tool(R.id.editor_add) { screen.events.turn("add") }
    private val color = tool(R.id.editor_color) { screen.events.turn("palette") }
    private val format = tool(R.id.editor_format) { formatting = true }
    private val undo = tool(R.id.editor_undo) { draft.step(back = true) }
    private val redo = tool(R.id.editor_redo) { draft.step(back = false) }
    private val more = tool(R.id.editor_more) { screen.events.turn("noteMore") }

    /** The buttons for marks, by the names that fields have for those. */
    private val marks =
        mapOf(
                "h1" to R.id.editor_h1,
                "h2" to R.id.editor_h2,
                "p" to R.id.editor_normal,
                "strong" to R.id.editor_bold,
                "em" to R.id.editor_italic,
                "u" to R.id.editor_underline,
                "" to R.id.editor_clear,
            )
            .mapValues { (mark, id) -> tool(id) { toggle(mark) } }

    /** OpenKeep's own. Keep only knows the links that are written out. */
    private val link = tool(R.id.editor_link) { screen.events.turn("link") }

    private val fill = MaterialShapeDrawable.createWithElevationOverlay(look, 0f)

    /** The color the bars were last made for. */
    private var worn: Int? = null

    /**
     * Whether text went on under the bar at the top and the one at the bottom when that was set.
     */
    private var under: Pair<Boolean, Boolean>? = null

    /** Whether the marks are at the bottom in place of the other controls. */
    private var open by mutableStateOf(false)

    var formatting
        get() = open
        set(value) {
            open = value
            controls.isVisible = !value
            formats.isVisible = value
        }

    init {
        toolbar.setNavigationOnClickListener { screen.events.up() }
        bottom.background = fill
        tool(R.id.editor_formats_hide) { formatting = false }
        bottom.findViewById<View>(R.id.editor_steps).setOnTouchListener { _, event ->
            val none = undo.isVisible && !undo.isEnabled && !redo.isEnabled
            (none && event.actionMasked == MotionEvent.ACTION_DOWN).also {
                if (it) screen.say(R.string.ed_undo_none)
            }
        }
    }

    private fun action(@StringRes name: Int, @DrawableRes icon: Int, act: () -> Unit): MenuItem {
        val button = LayoutInflater.from(look).inflate(R.layout.editor_button, toolbar, false)
        button.setOnClickListener { act() }
        return toolbar.menu.add(name).apply {
            actionView = button
            setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS)
            wear(name, icon)
        }
    }

    private fun MenuItem.wear(@StringRes name: Int, @DrawableRes icon: Int) {
        val words = look.getString(name)
        if (title == words && actionView?.tooltipText != null) return
        title = words
        (actionView as MaterialButton).run {
            setIconResource(icon)
            contentDescription = words
            tooltipText = words
        }
    }

    private fun tool(@IdRes id: Int, act: () -> Unit) =
        bottom.findViewById<MaterialButton>(id).apply { setOnClickListener { act() } }

    /** Has the bars offer what can be done with the note as it is. */
    fun show() {
        val note = screen.page.before ?: draft.current
        val editable = screen.editable
        val available = screen.available
        val pinned = note.optBoolean("pinned")
        val archived = note.optBoolean("archived")
        pin.isVisible = available
        pin.wear(
            if (pinned) R.string.ed_unpin else R.string.ed_pin,
            if (pinned) R.drawable.board_pinned else R.drawable.board_pin,
        )
        share.isVisible = available && screen.page.shares
        reminder.isVisible = available && !screen.page.shares
        archive.isVisible = available
        archive.wear(
            if (archived) R.string.ed_unarchive else R.string.ed_archive,
            if (archived) R.drawable.board_unarchive else R.drawable.board_archive,
        )
        add.isEnabled = editable
        color.isEnabled = available
        undo.isEnabled = editable && draft.canUndo
        redo.isEnabled = editable && draft.canRedo
        // The two only come up once there is something to undo, and then they stay.
        if (undo.isEnabled || redo.isEnabled) {
            undo.isVisible = true
            redo.isVisible = true
        }
        showMarks()
        showWay()
        wear()
    }

    /** Where a popup with what the note offers for this goes. */
    fun corner(asking: Asking): Corner {
        val edges = ViewCompat.getRootWindowInsets(bottom)?.edges ?: Insets.NONE
        val margin = look.pixels(14f)
        val button =
            when (asking) {
                Asking.Add -> add
                Asking.Colors -> color
                // The system has it begin below its own bar.
                Asking.Remind -> return Corner(top, Gravity.TOP or Gravity.END, margin, margin)
                else -> null
            }
        val low = edges.bottom + margin
        if (button == null) return Corner(bottom, Gravity.BOTTOM or Gravity.END, margin, low)
        val place = IntArray(2)
        button.getLocationInWindow(place)
        return Corner(button, Gravity.BOTTOM or Gravity.LEFT, place[0] + margin, low)
    }

    /** The arrow leads to the board. One beside the note needs none, but can be taken away. */
    private fun showWay() {
        val full = screen.page.full ?: return
        val name = look.getString(if (full) R.string.pane_dual else R.string.pane_full)
        if (toolbar.navigationContentDescription == name) return
        toolbar.navigationContentDescription = name
        toolbar.setNavigationIcon(if (full) R.drawable.pane_dual else R.drawable.pane_full)
    }

    private fun toggle(mark: String) {
        val field = screen.field ?: if (screen.rests) screen.begin() else null
        field?.toggle(mark)
    }

    /** Has the buttons for marks follow the text at the caret. */
    fun showMarks() {
        val field = screen.field?.takeIf { it.rich && screen.editable }
        val ready = field != null || screen.rests
        format.isEnabled = ready
        if (!ready && formatting) formatting = false
        val styles = field?.styles.orEmpty()
        for ((mark, button) in marks) {
            button.isEnabled = ready
            button.isSelected =
                ready && if (mark == "p") styles.none { it in headings } else mark in styles
        }
        link.isVisible = field?.id == R.id.editor_body
        link.isEnabled = field?.selects == true
        link.isSelected = "a" in styles
    }

    /** What the color or the background of the note has its buttons filled with. */
    private val shade: Int?
        get() {
            val own =
                buttonsOnArt[draft.current.optString("background")]
                    ?: buttonsOnColor[draft.current.optString("color")]
            return own?.let { (day, night) -> (if (look.dark) night else day).toInt() }
        }

    /** The fill of the buttons over the text. */
    val above: ColorStateList
        get() {
            val quiet = if (look.dark) colorSurfaceContainerHigh else colorSurfaceContainer
            return ColorStateList.valueOf(shade ?: look.themeColor(quiet))
        }

    /** Puts the bars in the color of the note. */
    private fun wear() {
        val color = screen.color
        if (color != worn) {
            worn = color
            for (item in listOf(pin, reminder, share, archive)) item.actionView!!
                .backgroundTintList = above
            val below = ColorStateList.valueOf(shade ?: look.themeColor(colorSurfaceContainer))
            for (button in listOf(add, this.color, format, undo, redo, more)) button
                .backgroundTintList = below
            top.isLifted = false
            top.setBackgroundColor(if (screen.drawn) Color.TRANSPARENT else color)
            under = null
        }
        top.isLiftOnScroll = screen.plain
        scrolled()
    }

    /** Sets the bars of a note without a color off from the text that goes on under them. */
    fun scrolled() {
        val rows = screen.list.rows
        val now = rows.canScrollVertically(-1) to rows.canScrollVertically(1)
        if (now == under) return
        under = now
        val lifted = screen.plain && now.first
        if (top.isLifted != lifted) top.isLifted = lifted
        val color =
            when {
                screen.drawn -> Color.TRANSPARENT
                screen.plain && now.second -> look.themeColor(colorSurfaceContainerHighest)
                else -> screen.color
            }
        fill.fillColor = ColorStateList.valueOf(color)
    }

    /**
     * Has the bars look like the note while the user is elsewhere. In Keep they still do
     * afterwards, for as long as neither end of the text comes into sight or goes out of it.
     */
    fun settle() {
        if (!screen.plain) return
        top.setBackgroundColor(screen.color)
        fill.fillColor = ColorStateList.valueOf(screen.color)
    }
}

/** The buttons for marks, which fade away where more of them follow. */
internal class FormatScroll(context: Context, attrs: AttributeSet?) :
    HorizontalScrollView(context, attrs) {
    private val fade = checkNotNull(context.getDrawable(R.drawable.editor_fade))

    /** How much of the buttons does not fit. */
    private var rest = 0

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        rest = getChildAt(0).measuredWidth - measuredWidth
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val mirrored = layoutDirection == LAYOUT_DIRECTION_RTL
        val more = if (mirrored) scrollX else rest - scrollX
        if (more <= 0) return
        val wide = minOf(more, fade.intrinsicWidth)
        val left = if (mirrored) scrollX else scrollX + width - wide
        fade.setBounds(left, 0, left + wide, height)
        fade.draw(canvas)
    }
}
