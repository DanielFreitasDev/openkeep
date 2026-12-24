package dev.openkeep.android

import android.annotation.SuppressLint
import android.graphics.Typeface
import android.os.Bundle
import android.text.util.Rfc822Tokenizer
import android.util.Patterns
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.AutoCompleteTextView
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.Filter
import android.widget.Filterable
import android.widget.ImageView
import android.widget.ListView
import android.widget.TextView
import androidx.annotation.LayoutRes
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.core.view.doOnNextLayout
import androidx.core.view.isVisible
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import org.json.JSONObject

/** As many people as a note takes, with its owner. */
private const val PEOPLE_MAX = 50

/** As many people as Keep suggests. */
private const val SUGGESTED_MAX = 5

/** What comes after an address when others follow. */
private val separators = charArrayOf(',', ';', '\n')

private val JSONObject.address
    get() = optString("email").lowercase()

private val String.isAddress
    get() = Patterns.EMAIL_ADDRESS.matcher(this).matches()

/** What the screen has to ask before it closes. */
internal enum class PeopleQuestion {
    Discard,
    Invalid,
    Leave,
}

internal interface PeopleEvents {
    fun close()

    fun ask(question: PeopleQuestion)

    /** Has [people] on the note from now on, but without the user if they are [leaving] it. */
    fun save(people: List<JSONObject>, leaving: Boolean)

    /** Forgets whom the note could not be shared with. */
    fun forget()

    /** Turns sharing on in the settings, for all notes. */
    fun turnOn()
}

/**
 * Keep's "Collaborators": the people on a note, and a field that adds to them. Nothing that is done
 * here counts until it is saved. [memory] is what outlives the screen when the device is turned.
 */
internal class PeopleScreen(
    private val context: BoardContext,
    private val account: Account,
    private val memory: Bundle,
    notes: List<JSONObject>,
    private val events: PeopleEvents,
) {
    @SuppressLint("InflateParams")
    val root = LayoutInflater.from(context).inflate(R.layout.collab, null) as ViewGroup
    private val list: RecyclerView = root.findViewById(R.id.collab_list)
    private val done: Button = root.findViewById(R.id.collab_save)
    private val field: AutoCompleteTextView?
        get() = list.findViewById(R.id.collab_who)

    /** Everybody the account shares notes with, whom it shares most of them with first. */
    private val known =
        notes
            .flatMap { it.rows("collaborators") }
            .groupBy { it.address }
            .values
            .sortedByDescending { it.size }
            .map { same -> same.find { it.has("userId") } ?: same.first() }
    private val me = account.email.lowercase()
    private val role = memory.getString(ROLE)

    private var note: JSONObject? = null

    /** Who is on the note as this screen has it, in the order they came. */
    private var people = emptyList<JSONObject>()
    private var suggested = emptyList<JSONObject>()

    /** Who has come to the note here, and the addresses of those who have left it. */
    private val added = memory.getStringArrayList(ADDED).orEmpty().mapTo(ArrayList(), ::JSONObject)
    private val removed = memory.getStringArrayList(REMOVED).orEmpty().toMutableSet()

    private var off: Snackbar? = null
    private val offers = Offers()
    private val rows = Rows()

    init {
        val toolbar: MaterialToolbar = root.findViewById(R.id.collab_toolbar)
        val title = if (role == VIEWER) R.string.collab_view_only else R.string.collab_title
        toolbar.write(context.getString(title), 18f)
        toolbar.setTitleTextColor(if (context.dark) 0xffe8eaed.toInt() else 0xff636363.toInt())
        toolbar.setNavigationOnClickListener {
            val changed = added.isNotEmpty() || removed.isNotEmpty() || typed().isNotEmpty()
            if (changed) events.ask(PeopleQuestion.Discard) else events.close()
        }
        done.keepType(14f, 500)
        done.setOnClickListener { save() }
        list.layoutManager = LinearLayoutManager(context)
        list.adapter = rows
        root.keepClear(toolbar, list)
    }

    /** Takes in the note as it is now. What has been done here stays on top of that. */
    fun show(note: JSONObject) {
        val first = this.note == null
        this.note = note
        val there = members()
        val addresses = there.mapTo(HashSet()) { it.address }
        added.removeAll { it.address in addresses && it.address !in removed }
        people = there.filterNot { it.address in removed } + added
        if (first) {
            val here = addresses + me + added.map { it.address }
            suggested = known.filterNot { it.address in here }.take(SUGGESTED_MAX)
        }
        val on = account.setting("sharingEnabled")
        done.isEnabled = on
        if (on) off?.dismiss()
        else if (off == null)
            off =
                snackbar(R.string.collab_off, Snackbar.LENGTH_INDEFINITE).apply {
                    setAction(R.string.collab_turn_on) { events.turnOn() }
                    display()
                }
        rows.refresh()
        if (!first || !memory.getBoolean(FOCUSED)) return
        list.scrollToPosition(rows.position(FIELD))
        list.doOnNextLayout { field?.let(Typing::start) }
    }

    /** The people on the note, which a new one has yet to hear of from the server. */
    private fun members(): List<JSONObject> {
        val there = note?.rows("collaborators").orEmpty()
        if (there.isNotEmpty()) return there
        val owner = known.find { it.address == me }?.cloneNote() ?: obj("email" to account.email)
        return listOf(owner.put("userId", account.user).put("role", OWNER))
    }

    /** Keep's "Save": first comes what is still in the field, then what there is to ask. */
    fun save() {
        val name = typed()
        if (name.isNotEmpty()) {
            val full = people.size >= PEOPLE_MAX
            val left = invite(name)
            if (left.isEmpty() || !full) field?.text?.clear()
            if (left.isNotEmpty()) return
        }
        val leaving = me in removed
        when {
            invalid().isNotEmpty() -> events.ask(PeopleQuestion.Invalid)
            leaving -> events.ask(PeopleQuestion.Leave)
            else -> finish()
        }
    }

    /** Closes the screen with everything as it is now. */
    fun finish() {
        if (added.isEmpty() && removed.isEmpty()) return events.close()
        // It is the user who goes, not the note: to it they belong until they are gone.
        val stay = members().filter { it.address !in removed || it.address == me }
        events.save(stay + added, me in removed)
    }

    /** The names among those added that are no addresses. */
    fun invalid() = added.map { it.optString("email") }.filterNot { it.isAddress }

    fun dropInvalid() {
        val invalid = added.filterNot { it.optString("email").isAddress }.toSet()
        added -= invalid
        people = people - invalid
        update()
    }

    private fun typed() = memory.getString(TYPED).orEmpty().trim()

    private fun snackbar(@StringRes text: Int, time: Int) =
        Snackbar.make(root.findViewById(R.id.collab_notices), text, time)

    /** Remembers what has been done here, and shows it. */
    private fun update() {
        memory.putStringArrayList(ADDED, added.mapTo(ArrayList()) { it.toString() })
        memory.putStringArrayList(REMOVED, ArrayList(removed))
        rows.refresh()
    }

    /** Puts somebody on the list. If that cannot be, it says why. */
    private fun add(email: String, name: String): Boolean {
        val address = email.lowercase()
        val objection =
            if (people.any { it.address == address }) R.string.collab_repeated
            else if (people.size >= PEOPLE_MAX) R.string.collab_full else null
        if (objection != null) {
            snackbar(objection, NOTICE_MS).display()
            return false
        }
        // Whoever was taken off here is back as if nothing had happened, or else in a new role.
        val back = members().find { it.address == address && it.optString("role") == role }
        if (back != null) removed -= address
        val named = name.ifBlank { known.find { it.address == address }?.optString("name") }
        val person =
            back ?: obj("email" to email, "name" to named, "role" to role).also { added.add(it) }
        people = people + person
        update()
        return true
    }

    private fun drop(email: String) {
        val person = people.find { it.optString("email") == email } ?: return
        people = people - person
        if (!added.remove(person)) removed += person.address
        update()
    }

    /** Adds the people that [text] names. Answers the addresses of those whom it could not. */
    private fun invite(text: String) =
        Rfc822Tokenizer.tokenize(text)
            .filter { !it.address.isNullOrBlank() }
            .filterNot { add(it.address.orEmpty(), it.name.orEmpty()) }
            .map { it.address }

    /** Goes by what is in the field now, where a separator has the names before it added. */
    private fun read(field: AutoCompleteTextView) {
        val text = field.text.toString()
        memory.putString(TYPED, text)
        val end = text.lastIndexOfAny(separators)
        if (end < 0) return
        val left = invite(text.substring(0, end))
        val rest = text.substring(end + 1).trimStart().ifEmpty { left.lastOrNull().orEmpty() }
        field.text.replace(0, text.length, rest)
    }

    private fun enter(field: AutoCompleteTextView) {
        val text = typed()
        if (text.isEmpty()) return field.clearFocus()
        // The first one on offer is meant, unless there is a whole address already.
        val first = if (field.isPopupShowing && !text.isAddress) offers.getItem(0) else null
        if (first == null) {
            if (invite(text).isEmpty()) field.text.clear()
            return
        }
        field.setText(first.optString("email"), false)
        field.setSelection(field.length())
        pick(field, first)
    }

    /** Adds [person], whose address the [field] has by now. */
    private fun pick(field: AutoCompleteTextView, person: JSONObject) {
        if (add(person.optString("email"), person.optString("name"))) field.text.clear()
    }

    private fun suggest(email: String) {
        val person = suggested.find { it.optString("email") == email } ?: return
        if (!add(email, person.optString("name"))) return
        suggested = suggested - person
        rows.refresh()
    }

    private fun inflate(@LayoutRes layout: Int, parent: ViewGroup): View =
        LayoutInflater.from(context).inflate(layout, parent, false)

    private fun View.sayWho(email: String, name: String) {
        val title: TextView = findViewById(R.id.collab_name)
        val address: TextView = findViewById(R.id.collab_email)
        val letter: TextView = findViewById(R.id.collab_letter)
        title.keepType(16f, style = Typeface.BOLD)
        title.text = name.ifBlank { email }
        address.keepType(14f)
        address.text = email
        address.isVisible = title.text != email
        letter.keepType(22f)
        letter.text = email.take(1).uppercase()
    }

    /** One line of the list. Two that are equal look the same. */
    private data class Row(
        val kind: Int,
        val email: String = "",
        val name: String = "",
        @StringRes val remark: Int? = null,
        /** Whether they are somebody here already, which gives them a picture. */
        val known: Boolean = false,
        /** Whether they can be taken off the note, or put on it. */
        val acts: Boolean = false,
    )

    private fun row(kind: Int, person: JSONObject, @StringRes remark: Int?, acts: Boolean) =
        Row(
            kind,
            person.optString("email"),
            person.optString("name"),
            remark,
            person.has("userId") || known.any { it.address == person.address },
            acts,
        )

    private fun JSONObject.canGo(): Boolean {
        val mine = note?.optString("role")
        return account.setting("sharingEnabled") &&
            optString("role") != OWNER &&
            // Somebody who may only look can only be taken off by the owner, or leave.
            (mine == OWNER || address == me || this in added || !isViewer() && mine != VIEWER)
    }

    private fun JSONObject.isViewer() = optString("role") == VIEWER

    private fun lines() = buildList {
        for (person in people) add(
            row(PERSON, person, R.string.collab_viewer.takeIf { person.isViewer() }, person.canGo())
        )
        val adds = account.setting("sharingEnabled") && note?.isViewer() == false
        if (adds) add(Row(FIELD))
        if (adds && suggested.isNotEmpty()) {
            add(Row(RULE))
            add(Row(SUGGESTIONS))
            for (person in suggested) add(row(SUGGESTED, person, null, acts = true))
        }
        val refused = note?.rows(REFUSED).orEmpty()
        if (refused.isEmpty()) return@buildList
        add(Row(LAST_RULE))
        add(Row(REFUSALS))
        for (person in refused) {
            val reason =
                when (person.optString("reason")) {
                    "collaborator_not_registered" -> R.string.collab_no_account
                    "sharing_disabled_for_target" -> R.string.collab_not_accepting
                    "collaborator_limit_reached" -> R.string.collab_limit
                    "sharing_disabled" -> R.string.collab_own_setting
                    else -> R.string.collab_failed
                }
            add(row(LEFT_OUT, person, reason, acts = false))
        }
    }

    private inner class PersonRow(parent: ViewGroup) :
        RecyclerView.ViewHolder(inflate(R.layout.collab_person, parent)) {
        private val face: ImageView = itemView.findViewById(R.id.collab_face)
        private val letter: View = itemView.findViewById(R.id.collab_letter)
        private val remark: TextView = itemView.findViewById(R.id.collab_remark)
        private val invalid: TextView = itemView.findViewById(R.id.collab_invalid)
        private val action: ImageView = itemView.findViewById(R.id.collab_action)

        init {
            remark.keepType(14f)
            invalid.keepType(14f, 500)
        }

        fun bind(row: Row) {
            itemView.sayWho(row.email, row.name)
            val refused = row.kind == LEFT_OUT
            letter.isVisible = row.known && !refused
            face.isVisible = !letter.isVisible
            face.setImageResource(
                if (refused) R.drawable.collab_error else R.drawable.collab_person
            )
            face.alpha = if (refused) .54f else 1f
            remark.isVisible = row.remark != null
            remark.text = row.remark?.let(context::getString)
            invalid.isVisible = row.kind == PERSON && !row.email.isAddress
            action.isVisible = row.acts
            if (row.kind == SUGGESTED) {
                action.setImageResource(R.drawable.board_add)
                action.contentDescription = context.getString(R.string.ed_add)
                action.setOnClickListener { suggest(row.email) }
                itemView.setOnClickListener { suggest(row.email) }
            } else {
                action.setImageResource(R.drawable.board_close)
                action.contentDescription = context.getString(R.string.delete)
                action.setOnClickListener { drop(row.email) }
            }
        }
    }

    private inner class FieldRow(parent: ViewGroup) :
        RecyclerView.ViewHolder(inflate(R.layout.collab_field, parent)) {
        private val field: AutoCompleteTextView = itemView.findViewById(R.id.collab_who)

        init {
            field.setText(memory.getString(TYPED), false)
            field.setSelection(field.length())
            field.setAdapter(offers)
            field.doAfterTextChanged { read(field) }
            field.setOnFocusChangeListener { _, focused -> memory.putBoolean(FOCUSED, focused) }
            field.setOnItemClickListener { _, _, at, _ -> pick(field, offers.getItem(at)) }
            field.setOnEditorActionListener { _, _, event ->
                // A key that is pressed comes once more when it is let go.
                if (event?.action != KeyEvent.ACTION_UP) enter(field)
                true
            }
            itemView.findViewById<View>(R.id.collab_add).setOnClickListener { Typing.start(field) }
        }
    }

    private inner class Rows : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        private var lines = emptyList<Row>()

        fun refresh() {
            val old = lines
            val next = lines()
            lines = next
            DiffUtil.calculateDiff(
                    object : DiffUtil.Callback() {
                        override fun getOldListSize() = old.size

                        override fun getNewListSize() = next.size

                        override fun areItemsTheSame(before: Int, now: Int) =
                            old[before].kind == next[now].kind &&
                                old[before].email.equals(next[now].email, ignoreCase = true)

                        override fun areContentsTheSame(before: Int, now: Int) =
                            old[before] == next[now]
                    },
                    false,
                )
                .dispatchUpdatesTo(this)
        }

        fun position(kind: Int) = lines.indexOfFirst { it.kind == kind }

        override fun getItemCount() = lines.size

        override fun getItemViewType(position: Int) = lines[position].kind

        override fun onCreateViewHolder(parent: ViewGroup, type: Int): RecyclerView.ViewHolder =
            when (type) {
                PERSON,
                SUGGESTED,
                LEFT_OUT -> PersonRow(parent)
                FIELD -> FieldRow(parent)
                RULE,
                LAST_RULE -> Plain(inflate(R.layout.collab_rule, parent))
                SUGGESTIONS ->
                    Plain(
                        inflate(R.layout.collab_heading, parent).also {
                            (it as TextView).keepType(14f, 500)
                        }
                    )
                else ->
                    Plain(inflate(R.layout.collab_refused, parent)).apply {
                        itemView.findViewById<TextView>(R.id.collab_refused).keepType(14f, 500)
                        val forget: TextView = itemView.findViewById(R.id.collab_forget)
                        forget.keepType(14f, 500, style = Typeface.BOLD)
                        forget.setOnClickListener { events.forget() }
                    }
            }

        override fun onBindViewHolder(row: RecyclerView.ViewHolder, position: Int) {
            if (row is PersonRow) row.bind(lines[position])
        }
    }

    private class Plain(view: View) : RecyclerView.ViewHolder(view)

    /** The people that the letters in the field begin to name. */
    private inner class Offers : BaseAdapter(), Filterable {
        private var found = emptyList<JSONObject>()

        override fun getCount() = found.size

        override fun getItem(position: Int) = found[position]

        override fun getItemId(position: Int) = position.toLong()

        override fun getView(position: Int, old: View?, parent: ViewGroup): View {
            val view = old ?: inflate(R.layout.collab_offer, parent)
            val person = getItem(position)
            view.sayWho(person.optString("email"), person.optString("name"))
            return view
        }

        override fun getFilter() =
            object : Filter() {
                override fun performFiltering(typed: CharSequence?): FilterResults {
                    val words = typed?.toString()?.folded().orEmpty()
                    val named =
                        known.filter {
                            val who = it.optString("name") + " " + it.optString("email")
                            words.isNotEmpty() && it.address != me && words in who.folded()
                        }
                    return FilterResults().apply {
                        values = named
                        count = named.size
                    }
                }

                override fun publishResults(typed: CharSequence?, results: FilterResults) {
                    found = (results.values as List<*>).filterIsInstance<JSONObject>()
                    notifyDataSetChanged()
                }

                override fun convertResultToString(result: Any?) =
                    (result as? JSONObject)?.optString("email").orEmpty()
            }
    }

    companion object {
        private const val NOTE = "note"
        private const val ROLE = "role"
        private const val TYPED = "typed"
        private const val FOCUSED = "focused"
        private const val ADDED = "added"
        private const val REMOVED = "removed"

        private const val OWNER = "owner"
        private const val EDITOR = "collaborator"
        private const val VIEWER = "viewer"

        private const val PERSON = 0
        private const val FIELD = 1
        private const val RULE = 2
        private const val SUGGESTIONS = 3
        private const val SUGGESTED = 4
        private const val LAST_RULE = 5
        private const val REFUSALS = 6
        private const val LEFT_OUT = 7

        /**
         * How the screen starts for [note]: with the caret in the field unless it is only to
         * [look], and for people who can edit the note unless it is for those who can only [view]
         * it.
         */
        fun start(note: JSONObject, look: Boolean = false, view: Boolean = false) =
            Bundle().apply {
                putString(NOTE, note.id)
                putString(ROLE, if (view) VIEWER else EDITOR)
                putBoolean(FOCUSED, !look)
            }

        fun noteOf(memory: Bundle) = memory.getString(NOTE)
    }
}

/** Shows who is on [note] over everything else, for as long as it is composed. */
@Composable
internal fun SharePeople(
    account: Account,
    memory: Bundle,
    note: JSONObject,
    notes: List<JSONObject>,
    save: (people: List<JSONObject>, leaving: Boolean) -> Unit,
    forget: () -> Unit,
    changed: () -> Unit,
    close: () -> Unit,
) {
    val context = boardContext()
    val saving by rememberUpdatedState(save)
    val forgetting by rememberUpdatedState(forget)
    val changing by rememberUpdatedState(changed)
    val closing by rememberUpdatedState(close)
    var asking by rememberSaveable { mutableStateOf<PeopleQuestion?>(null) }
    var settings by remember { mutableIntStateOf(0) }
    val screen = remember {
        val events =
            object : PeopleEvents {
                override fun close() = closing()

                override fun ask(question: PeopleQuestion) {
                    asking = question
                }

                override fun save(people: List<JSONObject>, leaving: Boolean) =
                    saving(people, leaving)

                override fun forget() = forgetting()

                override fun turnOn() {
                    account.set("sharingEnabled", true)
                    settings++
                    changing()
                }
            }
        PeopleScreen(context, account, memory, notes, events)
    }
    DisposableEffect(note, settings) {
        screen.show(note)
        onDispose {}
    }
    ShowScreen(screen.root, close)
    val question = asking ?: return
    // One question can lead to the next.
    val done = { if (asking == question) asking = null }
    when (question) {
        PeopleQuestion.Discard ->
            KeepDialog(
                title = stringResource(R.string.collab_discard),
                message = stringResource(R.string.collab_discard_message),
                confirm = stringResource(R.string.collab_discard_confirm),
                act = close,
                close = done,
            )
        PeopleQuestion.Invalid ->
            LeaveOut(
                remember { screen.invalid() },
                {
                    screen.dropInvalid()
                    screen.save()
                },
                done,
            )
        PeopleQuestion.Leave ->
            KeepDialog(
                title = stringResource(R.string.collab_ignore),
                message = pluralStringResource(R.plurals.leave_note_warning, 1),
                confirm = stringResource(R.string.ok),
                act = screen::finish,
                close = done,
            )
    }
}

/** Asks whether to share the note without these [names], which are no addresses. */
@Composable
private fun LeaveOut(names: List<String>, share: () -> Unit, close: () -> Unit) {
    val context = boardContext()
    val sharing by rememberUpdatedState(share)
    val dialog = remember {
        val inflater = LayoutInflater.from(context)
        val list = inflater.inflate(R.layout.collab_invalid, null) as ListView
        val message = inflater.inflate(R.layout.collab_invalid_message, list, false) as TextView
        fun say(text: Int) = context.resources.getQuantityText(text, names.size)
        message.keepType(18f)
        message.text = say(R.plurals.collab_invalid_message)
        list.addHeaderView(message, null, false)
        list.adapter =
            object : ArrayAdapter<String>(context, R.layout.collab_invalid_email, names) {
                override fun getView(position: Int, old: View?, parent: ViewGroup) =
                    super.getView(position, old, parent).also {
                        (it as TextView).keepType(18f, style = Typeface.BOLD)
                    }
            }
        MaterialAlertDialogBuilder(context)
            .setTitle(say(R.plurals.collab_invalid_title))
            .setView(list)
            .setPositiveButton(R.string.collab_share) { _, _ -> sharing() }
            .setNegativeButton(R.string.cancel, null)
            .create()
    }
    ShowDialog(dialog, close)
}
