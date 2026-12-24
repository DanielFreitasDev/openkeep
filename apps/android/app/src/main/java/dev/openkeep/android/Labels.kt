package dev.openkeep.android

import android.annotation.SuppressLint
import android.graphics.Typeface
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.animation.AnimationUtils
import android.view.inputmethod.EditorInfo
import android.widget.CheckBox
import android.widget.EditText
import android.widget.TextView
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.annotation.LayoutRes
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat.AccessibilityActionCompat
import androidx.core.view.children
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.appbar.MaterialToolbar
import org.json.JSONObject

/** Slides [view] in over the others, the way Keep's full screens come and go. */
internal fun ViewGroup.slideIn(view: View) {
    addView(view)
    requestApplyInsets()
    view.startAnimation(AnimationUtils.loadAnimation(context, R.anim.board_enter))
}

/** The layout draws [view] until its animation is over, but no touch reaches it any more. */
internal fun ViewGroup.slideOut(view: View) {
    view.startAnimation(AnimationUtils.loadAnimation(context, R.anim.board_leave))
    removeView(view)
}

/** Shows [screen] over everything else in the window, for as long as it is composed. */
@Composable
internal fun ShowScreen(screen: ViewGroup, close: () -> Unit) {
    val activity = checkNotNull(LocalActivity.current)
    // Turning the device brings the screen back without the slide.
    var shown by rememberSaveable { mutableStateOf(false) }
    DisposableEffect(Unit) {
        val window: ViewGroup = activity.findViewById(android.R.id.content)
        val covered = window.children.filterIsInstance<ViewGroup>().toList()
        if (shown) window.addView(screen) else window.slideIn(screen)
        shown = true
        covered.forEach { it.reachable = false }
        val shortcuts = (activity as? MainActivity)?.shortcuts
        shortcuts?.covered = true
        onDispose {
            shortcuts?.covered = false
            // The window goes as well, and what has the focus in it is to have it in the next.
            if (activity.isChangingConfigurations) return@onDispose
            covered.forEach { it.reachable = true }
            Typing.stop(screen)
            window.slideOut(screen)
        }
    }
    BackHandler(onBack = close)
}

/** Keeps the [toolbar] of this screen and the [list] under it clear of what the system shows. */
internal fun ViewGroup.keepClear(toolbar: View, list: View) =
    ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
        val taken =
            insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
        toolbar.updateLayoutParams<ViewGroup.MarginLayoutParams> {
            leftMargin = taken.left
            rightMargin = taken.right
        }
        list.updatePadding(left = taken.left, right = taken.right, bottom = taken.bottom)
        insets
    }

/**
 * A list of labels under an app bar, made of the same classes as Keep's. [memory] is what outlives
 * the screen when the device is turned.
 */
internal abstract class LabelScreen(
    protected val context: BoardContext,
    protected val book: LabelBook,
    protected val memory: Bundle,
    close: () -> Unit,
) {
    @SuppressLint("InflateParams")
    val root = LayoutInflater.from(context).inflate(R.layout.labels, null) as ViewGroup
    protected val toolbar: MaterialToolbar = root.findViewById(R.id.labels_toolbar)
    protected val list: RecyclerView = root.findViewById(R.id.labels_list)

    protected var labels = emptyList<JSONObject>()
        private set

    /** The labels made on this screen, which stay on top of the others until it closes. */
    private val fresh = memory.getStringArrayList(FRESH) ?: ArrayList()

    init {
        toolbar.setNavigationOnClickListener {
            Typing.stop(root)
            close()
        }
        list.layoutManager = LinearLayoutManager(context)
        root.keepClear(toolbar, list)
    }

    protected fun arrange() {
        val (new, old) = book.labels.partition { it.id in fresh }
        labels = new.sortedBy { fresh.indexOf(it.id) } + old
    }

    /** Takes in the names as they are now and leaves every label in its place. */
    protected fun reread() {
        labels = labels.mapNotNull { old -> book.labels.find { it.id == old.id } }
    }

    protected fun make(name: String): JSONObject =
        book.create(name).also {
            fresh.add(0, it.id)
            memory.putStringArrayList(FRESH, fresh)
        }

    protected fun inflate(@LayoutRes layout: Int, parent: ViewGroup): View =
        LayoutInflater.from(context).inflate(layout, parent, false)

    protected companion object {
        const val FRESH = "fresh"
        const val NEW = 0
        const val LABEL = 1
        const val NOTE = 2

        /** Tells rows apart from one list to the next. The first row has no label to do it by. */
        fun idOf(label: String) = label.hashCode().toLong()

        const val NEW_ID = -101L
        const val NOTE_ID = -102L
    }
}

/** Keep's "Edit labels": a row that makes a label, then one for each label there is. */
internal class LabelEditor(
    context: BoardContext,
    book: LabelBook,
    memory: Bundle,
    close: () -> Unit,
    /** Asks whether to delete a label. */
    private val delete: (id: String) -> Unit,
) : LabelScreen(context, book, memory, close) {
    private var creating
        get() = memory.getBoolean(CREATING)
        set(value) = memory.putBoolean(CREATING, value)

    /** The label whose name is being changed. */
    private var editing: String?
        get() = memory.getString(EDITING)
        set(value) = memory.putString(EDITING, value)

    private val rows = Editors()

    init {
        toolbar.write(context.getString(R.string.edit_labels_title), 18f)
        list.adapter = rows
        show()
    }

    /** Takes in the labels as they are now. */
    fun show() {
        // A label keeps its place while its name changes under the reader's fingers.
        fun names(labels: List<JSONObject>) = labels.associate { it.id to it.name }
        if (names(book.labels) == names(labels)) return
        arrange()
        rows.notifyDataSetChanged()
    }

    private fun newRow() = list.findViewHolderForItemId(NEW_ID) as? NewRow

    private fun row(id: String) = list.findViewHolderForItemId(idOf(id)) as? LabelRow

    private fun create(on: Boolean) {
        if (on) edit(null)
        newRow()?.open(on)
    }

    private fun edit(id: String?) {
        val old = editing
        if (id == old) return
        // A field that loses the focus ends the editing, which must not be the next one's.
        editing = null
        if (old != null) row(old)?.open(false)
        if (id == null) return
        if (creating) create(false)
        editing = id
        row(id)?.open(true)
    }

    private fun save(name: String) {
        val objection = if (name.isEmpty()) null else book.labels.objection(name)
        if (objection != null) return newRow()?.complain(objection) ?: Unit
        create(false)
        Typing.stop(root)
        if (name.isEmpty()) return
        make(name)
        show()
    }

    /** A row with a field in it. Open, it takes a name and has a line above and below. */
    private abstract inner class FieldRow(@LayoutRes layout: Int, parent: ViewGroup) :
        RecyclerView.ViewHolder(inflate(layout, parent)) {
        protected val field: EditText = itemView.findViewById(R.id.labels_field)
        private val error: TextView = itemView.findViewById(R.id.labels_error)

        /** Views that come with the open row, and those that make room for them. */
        protected abstract val tools: List<View>
        protected abstract val rest: List<View>

        /** Whether the field just had to turn letters away. */
        protected var full = false
            private set

        init {
            field.keepType(16f, contextual = false)
            error.keepType(12f, tracking = CAPTION_TRACKING)
        }

        protected fun limit() {
            full = false
            field.filters =
                arrayOf(
                    NameLimit {
                        full = it
                        complain(if (it) R.string.label_long else null)
                    }
                )
        }

        protected fun find(vararg ids: Int): List<View> = ids.map { itemView.findViewById(it) }

        fun complain(@StringRes objection: Int?) {
            error.isVisible = objection != null
            error.text = objection?.let(context::getString)
        }

        open fun open(on: Boolean) {
            if (on) Typing.start(field) else field.clearFocus()
            tools.forEach { it.isVisible = on }
            rest.forEach { it.isVisible = !on }
        }
    }

    private inner class NewRow(parent: ViewGroup) : FieldRow(R.layout.labels_create, parent) {
        override val tools =
            find(R.id.labels_cancel, R.id.labels_save, R.id.labels_top, R.id.labels_bottom)
        override val rest = find(R.id.labels_add)

        init {
            field.setText(memory.getString(NAME))
            field.setSelection(field.length())
            limit()
            field.doAfterTextChanged { memory.putString(NAME, it.toString()) }
            field.setOnFocusChangeListener { _, focused -> if (focused) create(true) }
            field.setOnEditorActionListener { _, action, _ ->
                (action == EditorInfo.IME_ACTION_DONE).also { if (it) save(name()) }
            }
            itemView.findViewById<View>(R.id.labels_add).setOnClickListener { create(true) }
            itemView.findViewById<View>(R.id.labels_save).setOnClickListener { save(name()) }
            itemView.findViewById<View>(R.id.labels_cancel).setOnClickListener {
                create(false)
                Typing.stop(root)
            }
        }

        private fun name() = field.text.toString().trim()

        override fun open(on: Boolean) {
            creating = on
            super.open(on)
            if (on) return
            field.text = null
            complain(null)
        }
    }

    private inner class LabelRow(parent: ViewGroup) : FieldRow(R.layout.labels_edit, parent) {
        override val tools =
            find(R.id.labels_delete, R.id.labels_save, R.id.labels_top, R.id.labels_bottom)
        override val rest = find(R.id.labels_icon, R.id.labels_pencil)
        private lateinit var id: String

        init {
            field.doAfterTextChanged { rename(it.toString().trim()) }
            field.setOnFocusChangeListener { _, focused ->
                if (focused) edit(id) else if (id == editing) edit(null)
            }
            field.setOnEditorActionListener { _, action, _ ->
                if (action == EditorInfo.IME_ACTION_DONE) edit(null)
                false
            }
            itemView.findViewById<View>(R.id.labels_pencil).setOnClickListener { edit(id) }
            itemView.findViewById<View>(R.id.labels_save).setOnClickListener {
                Typing.stop(root)
                edit(null)
            }
            itemView.findViewById<View>(R.id.labels_delete).setOnClickListener {
                Typing.stop(root)
                edit(null)
                delete(id)
            }
        }

        fun bind(label: JSONObject) {
            id = label.id
            write(label.name)
            limit()
            val on = id == editing
            if (on) field.setSelection(field.length())
            open(on)
        }

        /** Each acceptable name counts as soon as it is typed. The last one stays. */
        private fun rename(name: String) {
            if (id != editing || full) return
            val objection = book.labels.objection(name, id)
            complain(objection)
            if (objection != null || name == label()?.name) return
            book.rename(id, name)
            reread()
        }

        override fun open(on: Boolean) {
            super.open(on)
            if (!on) label()?.let { write(it.name) }
            complain(if (on) book.labels.objection(field.text.toString().trim(), id) else null)
        }

        private fun label() = labels.find { it.id == id }

        /** The web app allows longer names than the field does. They show whole all the same. */
        private fun write(name: String) {
            if (field.text.toString() == name) return
            val limit = field.filters
            field.filters = emptyArray()
            field.setText(name)
            field.filters = limit
        }
    }

    private inner class Editors : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        init {
            setHasStableIds(true)
        }

        override fun getItemCount() = labels.size + 1

        override fun getItemViewType(position: Int) =
            when {
                position > 0 -> LABEL
                labels.size < LABELS_MAX -> NEW
                else -> NOTE
            }

        override fun getItemId(position: Int) =
            when (getItemViewType(position)) {
                NEW -> NEW_ID
                NOTE -> NOTE_ID
                else -> idOf(labels[position - 1].id)
            }

        override fun onCreateViewHolder(parent: ViewGroup, type: Int): RecyclerView.ViewHolder =
            when (type) {
                NEW -> NewRow(parent)
                LABEL -> LabelRow(parent)
                else ->
                    object : RecyclerView.ViewHolder(inflate(R.layout.labels_limit, parent)) {
                        init {
                            itemView
                                .findViewById<TextView>(R.id.labels_name)
                                .keepType(16f, style = Typeface.ITALIC)
                        }
                    }
            }

        override fun onBindViewHolder(row: RecyclerView.ViewHolder, position: Int) {
            if (row is NewRow) row.open(creating)
            if (row is LabelRow) row.bind(labels[position - 1])
        }
    }

    companion object {
        private const val CREATING = "creating"
        private const val EDITING = "editing"
        private const val NAME = "name"

        /** How the screen starts: ready to take a new label's name, or not. */
        fun start(creating: Boolean) = Bundle().apply { putBoolean(CREATING, creating) }
    }
}

/** Keep's label picker: a field that narrows the labels down or names a new one. */
internal class LabelPicker(
    context: BoardContext,
    book: LabelBook,
    memory: Bundle,
    close: () -> Unit,
    /** Puts a label on the notes at hand, or takes it off them. */
    private val put: (id: String, on: Boolean) -> Unit,
) : LabelScreen(context, book, memory, close) {
    private val field: EditText = root.findViewById(R.id.labels_query)
    private var notes = emptyList<Set<String>>()
    private var found = emptyList<JSONObject>()

    /** Whether the field just had to turn letters away. */
    private var full = false
    private val rows = Picks()

    init {
        field.isVisible = true
        field.keepType(16f, contextual = false)
        field.setTextColor(context.themeColor(R.attr.boardInk))
        field.setHintTextColor(if (context.dark) 0xff9aa0a6.toInt() else 0x4d000000)
        field.setText(memory.getString(QUERY))
        field.setSelection(field.length())
        field.filters =
            arrayOf(
                NameLimit {
                    full = it
                    rows.notifyDataSetChanged()
                }
            )
        field.doAfterTextChanged {
            memory.putString(QUERY, it.toString())
            search()
        }
        field.setOnFocusChangeListener { _, focused -> memory.putBoolean(FOCUSED, focused) }
        field.setOnEditorActionListener { _, action, _ ->
            action == EditorInfo.IME_ACTION_DONE && finish()
        }
        list.adapter = rows
    }

    /** Takes in the labels as they are now, and those of the notes at hand. */
    fun show(notes: List<JSONObject>) {
        val first = this.notes.isEmpty()
        this.notes = notes.map { it.ids() }
        arrange()
        search()
        // With no label to pick there is only one thing to do here.
        if (first && (labels.isEmpty() || memory.getBoolean(FOCUSED))) Typing.start(field)
    }

    private fun query() = field.text.toString().trim()

    private fun twin() = labels.find { it.name.equals(query(), ignoreCase = true) }

    /** The row above the labels: an offer to make one, or why there cannot be one. */
    @StringRes
    private fun offer(): Int? =
        when {
            full -> R.string.label_long
            query().isEmpty() || twin() != null -> null
            labels.size >= LABELS_MAX -> R.string.label_limit
            '/' in query() -> R.string.label_slash
            else -> R.string.create_label_named
        }

    private fun search() {
        found = labels.filter { it.name.contains(query(), ignoreCase = true) }
        rows.notifyDataSetChanged()
    }

    private fun finish(): Boolean {
        if (offer() == R.string.create_label_named) add() else toggle(twin() ?: return false)
        return true
    }

    private fun add() {
        put(make(query()).id, true)
        field.text = null
        Typing.stop(root)
        field.clearFocus()
    }

    private fun uses(label: JSONObject) = notes.count { label.id in it }

    private fun toggle(label: JSONObject) = put(label.id, uses(label) < notes.size)

    /** Keep makes all rows of one layout: the labels, the offer and what stands in its place. */
    private inner class PickRow(parent: ViewGroup) :
        RecyclerView.ViewHolder(inflate(R.layout.labels_pick, parent)) {
        private val icon: View = itemView.findViewById(R.id.labels_icon)
        private val plus: View = itemView.findViewById(R.id.labels_plus)
        private val text: TextView = itemView.findViewById(R.id.labels_name)
        private val touch: View = itemView.findViewById(R.id.labels_touch)
        private val check: CheckBox = itemView.findViewById(R.id.labels_check)
        private val some: View = itemView.findViewById(R.id.labels_some)

        init {
            text.keepType(16f)
        }

        fun offer(@StringRes offer: Int) {
            val makes = offer == R.string.create_label_named
            text.text = if (makes) context.getString(offer, query()) else context.getString(offer)
            if (!makes) {
                text.isSingleLine = false
                text.keepType(16f, style = Typeface.ITALIC)
                if (offer != R.string.label_limit)
                    text.setTextColor(context.themeColor(androidx.appcompat.R.attr.colorError))
            }
            val shown = if (makes) listOf(text, plus, touch) else listOf(text)
            (itemView as ViewGroup).children.forEach { it.isVisible = it in shown }
            touch.setOnClickListener { add() }
        }

        fun bind(label: JSONObject) {
            val uses = uses(label)
            val partly = uses in 1 until notes.size
            text.text = label.name
            plus.isVisible = false
            some.isVisible = partly
            check.setOnCheckedChangeListener(null)
            check.isVisible = !partly
            check.isChecked = uses > 0
            check.setOnCheckedChangeListener { _, _ -> toggle(label) }
            check.contentDescription = label.name
            some.setOnClickListener { toggle(label) }
            touch.setOnClickListener { toggle(label) }
            ViewCompat.replaceAccessibilityAction(
                itemView,
                AccessibilityActionCompat.ACTION_CLICK,
                context.getString(
                    if (uses == notes.size) R.string.label_uncheck else R.string.label_check
                ),
            ) { _, _ ->
                toggle(label)
                true
            }
        }
    }

    private inner class Picks : RecyclerView.Adapter<PickRow>() {
        init {
            setHasStableIds(true)
        }

        private fun label(position: Int) = found[position - (itemCount - found.size)]

        override fun getItemCount() = found.size + if (offer() == null) 0 else 1

        override fun getItemViewType(position: Int) =
            when {
                position > 0 || offer() == null -> LABEL
                offer() == R.string.create_label_named -> NEW
                else -> NOTE
            }

        override fun getItemId(position: Int) =
            when (getItemViewType(position)) {
                NEW -> NEW_ID
                NOTE -> NOTE_ID
                else -> idOf(label(position).id)
            }

        override fun onCreateViewHolder(parent: ViewGroup, type: Int) = PickRow(parent)

        override fun onBindViewHolder(row: PickRow, position: Int) =
            if (row.itemViewType == LABEL) row.bind(label(position)) else row.offer(offer()!!)
    }

    companion object {
        private const val QUERY = "query"
        private const val FOCUSED = "focused"
        private const val NOTES = "notes"

        /** How the screen starts, for the labels of [notes]. */
        fun start(notes: List<JSONObject>) =
            Bundle().apply { putStringArrayList(NOTES, notes.mapTo(ArrayList()) { it.id }) }

        fun notesOf(memory: Bundle): List<String> = memory.getStringArrayList(NOTES).orEmpty()
    }
}

/** Shows the label picker for as long as it is composed. */
@Composable
internal fun PickLabels(
    book: LabelBook,
    memory: Bundle,
    notes: List<JSONObject>,
    put: (id: String, on: Boolean) -> Unit,
    close: () -> Unit,
) {
    val context = boardContext()
    val putting by rememberUpdatedState(put)
    val closing by rememberUpdatedState(close)
    val picker = remember {
        LabelPicker(context, book, memory, { closing() }) { id, on -> putting(id, on) }
    }
    LaunchedEffect(notes, book.labels) { picker.show(notes) }
    ShowScreen(picker.root, close)
}
