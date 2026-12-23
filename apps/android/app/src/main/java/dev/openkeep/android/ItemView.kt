package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Context
import android.os.Bundle
import android.text.SpannableStringBuilder
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.HapticFeedbackConstants.LONG_PRESS
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ContentInfoCompat
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONObject

/** Which items an item is listed with: all of them, or those that are as checked as it is. */
internal enum class Place {
    All,
    Open,
    Checked,
}

/** Names the row of an item by its field, whose id never changes. */
internal data class ItemKey(val place: Place, val field: String)

/** An item of the list, or with [gap] the empty place it has there while it is dragged. */
internal class ItemRow(
    val screen: EditorView,
    val item: JSONObject,
    val place: Place,
    private val list: Checklist,
    private val gap: Boolean = false,
) : RowList.Row(if (gap) "gap" else ItemKey(place, screen.draft.field(item.id))), TextRow {
    val draft
        get() = screen.draft

    val id = item.id
    override val field = draft.field(id)

    /** An item that is not checked itself but heads checked ones, which lists it a second time. */
    val faded = place == Place.Checked && !item.checked

    private val moves = screen.editable && place != Place.Checked
    val removes = screen.editable && !faded

    /** Whether it has a grip, which moves it up and down, under other items and out again. */
    val grips = moves && !gap

    val indents
        get() = moves && list.canIndent(id)

    val outdents
        get() = moves && list.canOutdent(id)

    fun steps(down: Boolean) = moves && list.canStep(id, down)

    override val fades
        get() = !gap

    override fun create(parent: ViewGroup): View =
        LayoutInflater.from(parent.context).inflate(R.layout.editor_item, parent, false)

    override fun bind(view: View) {
        (view as ItemView).show(this)
        view.isInvisible = gap
    }

    override fun clear(view: View) = (view as ItemView).clear()

    override fun text(view: View): TextView = view.findViewById(R.id.editor_item_text)

    override val content
        get() = item.optString("text").takeUnless { faded }
}

/**
 * An item of a list: its grip, its box and its text. A finger pulls it sideways to have it under
 * the item above or no longer so.
 */
internal class ItemView(context: Context, attrs: AttributeSet?) : LinearLayout(context, attrs) {
    private var row: ItemRow? = null
    private lateinit var gap: View
    private lateinit var grip: View
    private lateinit var box: CheckBox
    private lateinit var field: EditorField
    private lateinit var remove: View

    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val level = context.pixels(38f)
    private val far = context.pixels(30f)

    /** How far the finger has pulled the item, once that is more than a tremble. */
    private var pull = 0f

    // A grip is nothing to click on, and a screen reader has other ways to move an item.
    @SuppressLint("ClickableViewAccessibility")
    override fun onFinishInflate() {
        super.onFinishInflate()
        gap = findViewById(R.id.editor_item_gap)
        grip = findViewById(R.id.editor_item_grip)
        box = findViewById(R.id.editor_item_check)
        field = findViewById(R.id.editor_item_text)
        remove = findViewById(R.id.editor_item_remove)
        field.keepType(16f, contextual = false)
        field.most = ITEM_MAX
        grip.setOnTouchListener { _, event ->
            if (event.actionMasked == MotionEvent.ACTION_DOWN) {
                performHapticFeedback(LONG_PRESS)
                if (row?.grips == true) row?.screen?.list?.grab(this)
            }
            true
        }
        box.setOnClickListener { row?.run { draft.check(id, box.isChecked) } }
        box.accessibilityDelegate = actions
        remove.setOnClickListener { row?.run { draft.remove(id) } }
    }

    fun show(next: ItemRow) {
        row = next
        val item = next.item
        if (box.isChecked != item.checked) {
            box.isChecked = item.checked
            box.jumpDrawablesToCurrentState()
        }
        box.isEnabled = next.removes
        grip.isInvisible = !next.grips
        field.listener = writing
        field.helper = next.screen.suggestions
        field.isEnabled = !next.faded
        field.isFocusable = next.removes
        field.isFocusableInTouchMode = next.removes
        field.checked = item.checked
        field.labels = next.screen.tags
        field.show(next.field, item.entryHtml())
        next.screen.find.run { field.find(words, if (next.faded) -1 else at(next.field)) }
        showLevel()
        showRemove()
    }

    fun clear() {
        row = null
        pull = 0f
        field.clear()
    }

    /** Shows the item as the copy that a finger drags. */
    fun float(row: ItemRow, color: Int) = apply {
        show(row)
        setBackgroundColor(color)
        field.isFocusable = false
        grip.isInvisible = false
    }

    private fun showRemove() {
        val row = row ?: return
        remove.isInvisible = !row.removes || !field.hasFocus()
        // A screen reader deletes an item by an action of its text.
        if (context.exploredByTouch()) remove.isVisible = false
    }

    private fun showLevel() {
        val row = row ?: return
        val pulled = if (layoutDirection == LAYOUT_DIRECTION_RTL) -pull else pull
        val least = if (pulled < 0 && row.outdents) -level else 0
        val most = if (pulled > 0 && row.indents) level else 0
        val start = if (row.item.under) level else 0
        val width = start + pulled.roundToInt().coerceIn(least, most)
        if (gap.layoutParams.width != width) gap.layoutParams = LayoutParams(width, 0)
    }

    private fun pull(by: Float) {
        pull = by
        showLevel()
    }

    private val pulls =
        GestureDetector(
                context,
                object : GestureDetector.SimpleOnGestureListener() {
                    override fun onScroll(
                        down: MotionEvent?,
                        now: MotionEvent,
                        dx: Float,
                        dy: Float,
                    ): Boolean {
                        if (down == null || row?.place == Place.Checked) return false
                        pull((now.x - down.x).let { if (abs(it) > slop) it else 0f })
                        return pull != 0f
                    }
                },
            )
            .apply { setIsLongpressEnabled(false) }

    override fun onInterceptTouchEvent(event: MotionEvent) =
        super.onInterceptTouchEvent(event) || row != null && pulls.onTouchEvent(event)

    // The item takes no clicks, only pulls.
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        val row = row ?: return false
        val taken = pulls.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_CANCEL) pull(0f)
        if (event.actionMasked == MotionEvent.ACTION_UP) {
            val pulled = pull
            pull(0f)
            val under = (pulled > 0) != (layoutDirection == LAYOUT_DIRECTION_RTL)
            if (abs(pulled) > far && if (under) row.indents else row.outdents)
                row.draft.indent(row.id, under)
        }
        return taken
    }

    private val writing =
        object : EditorField.Listener {
            override fun written(text: String, html: String, edit: Edit, before: Caret?) {
                val row = row ?: return
                val more = text.count { it == '\n' }
                if (more == 0) return row.draft.write(row.id, text, html, edit, before)
                val lines = SpannableStringBuilder(field.text)
                if (row.draft.spread(row.id, lines, field.selectionStart, before)) return
                row.screen.say(
                    if (row.draft.fits(more)) R.string.ed_item_full else R.string.ed_list_full
                )
                row.screen.render()
            }

            override fun focused(on: Boolean) {
                showRemove()
                row?.screen?.focused(field, on)
            }

            override fun styled() {
                row?.screen?.styled(field)
            }

            override fun entered(from: Int, to: Int): Boolean {
                val row = row ?: return false
                if (!row.draft.split(row.id, from, to)) row.screen.say(R.string.ed_list_full)
                return true
            }

            override fun erasedBefore(): Boolean {
                row?.takeIf { it.place != Place.Checked }?.run { draft.join(id) }
                return true
            }

            override fun left(forward: Boolean) = row?.run { screen.leave(this, forward) } == true

            override fun undo() {
                row?.draft?.step(back = true)
            }

            override fun full() {
                row?.screen?.say(R.string.ed_item_full)
            }

            override fun linked(text: String, url: String) {
                row?.screen?.linked(text, url)
            }

            override fun pictured(content: ContentInfoCompat) {
                row?.screen?.paste(content)
            }

            override val deletes
                get() = row?.removes == true

            override fun delete() {
                row?.run { draft.remove(id) }
            }
        }

    /** What a screen reader can do with the item besides checking it. */
    private val actions =
        object : AccessibilityDelegate() {
            override fun onInitializeAccessibilityNodeInfo(
                host: View,
                info: AccessibilityNodeInfo,
            ) {
                super.onInitializeAccessibilityNodeInfo(host, info)
                val row = row ?: return
                fun offer(action: Int, name: Int) =
                    info.addAction(AccessibilityAction(action, context.getString(name)))
                if (row.indents) offer(R.id.editor_indent, R.string.ed_indent)
                if (row.outdents) offer(R.id.editor_outdent, R.string.ed_outdent)
                if (row.steps(down = true)) offer(R.id.editor_down, R.string.ed_down)
                if (row.steps(down = false)) offer(R.id.editor_up, R.string.ed_up)
                if (row.removes) offer(R.id.editor_delete, R.string.delete)
            }

            override fun performAccessibilityAction(
                host: View,
                action: Int,
                args: Bundle?,
            ): Boolean {
                val row = row ?: return false
                when (action) {
                    R.id.editor_indent -> row.draft.indent(row.id, under = true)
                    R.id.editor_outdent -> row.draft.indent(row.id, under = false)
                    R.id.editor_down -> row.draft.step(row.id, down = true)
                    R.id.editor_up -> row.draft.step(row.id, down = false)
                    R.id.editor_delete -> row.draft.remove(row.id)
                    else -> return super.performAccessibilityAction(host, action, args)
                }
                return true
            }
        }
}
