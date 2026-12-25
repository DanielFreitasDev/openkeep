package dev.openkeep.android

import android.os.Bundle
import androidx.activity.BackEventCompat
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.viewModelScope
import com.google.android.material.R.attr.colorSurface
import com.google.android.material.R.attr.colorSurfaceContainerLow
import kotlinx.coroutines.CancellationException
import org.json.JSONObject

/** The open note as it is being written, for the activity that takes over when the screen turns. */
internal class OpenNote : ViewModel() {
    var draft: Draft? = null
    var media: EditorMedia? = null
    var caret: Caret? = null
    var place: Bundle? = null
    var search: Bundle? = null
}

/**
 * Has the user read and write [note] on the [stage]. Its buttons still show the note as it was
 * [before] an action until the snackbar for that is up. One that was [made] just now waits to be
 * written in. It may [start] with something else than text. The gesture that goes [back] mostly has
 * it [close].
 */
@Composable
internal fun Editor(
    note: JSONObject,
    before: JSONObject?,
    made: Boolean,
    start: Start?,
    account: Account,
    book: LabelBook,
    look: BoardContext,
    stage: NoteStage,
    notices: Notices,
    save: (JSONObject, JSONObject) -> Unit,
    turn: (String) -> Unit,
    mutate: (String) -> Unit,
    permit: () -> Unit,
    close: () -> Unit,
    back: () -> Unit,
    up: () -> Unit,
) {
    val activity = checkNotNull(LocalActivity.current) as FragmentActivity
    val saving by rememberUpdatedState(save)
    val turning by rememberUpdatedState(turn)
    val mutating by rememberUpdatedState(mutate)
    val closing by rememberUpdatedState(close)
    val returning by rememberUpdatedState(back)
    val rising by rememberUpdatedState(up)
    val popups = look.resources.getBoolean(R.bool.editor_popups)
    // As in Keep a dialog or a sheet comes back after a turn of the device, and a popup does not.
    val asked =
        Saver<Asking?, String>(
            { now -> now.takeUnless { popups && it?.inSheet == true }?.name.orEmpty() },
            { name -> Asking.entries.find { it.name == name } },
        )
    var asking by
        rememberSaveable(stateSaver = asked) {
            mutableStateOf(if (start == Start.Remind) Asking.Remind else null)
        }

    val memory = account.memory
    val folding = "folded-${note.id}"
    var folded by remember { mutableStateOf(memory.getBoolean(folding, false)) }

    val open = remember { ViewModelProvider(activity)[OpenNote::class.java] }
    val kept = remember { open.draft?.takeIf { it.current.id == note.id } }
    val draft = remember { kept ?: Draft(note) }
    val new = remember { kept == null && made }
    val view = remember {
        lateinit var view: EditorView
        val events =
            object : EditorEvents {
                override fun close() = closing()

                override fun up() = rising()

                override fun turn(page: String) {
                    asking =
                        when (page) {
                            "add" -> Asking.Add
                            "palette" -> Asking.Colors
                            "noteMore" -> Asking.More
                            "link" -> Asking.Link
                            // A few times to choose from, until there is a reminder to change.
                            "reminder" -> Asking.Remind.takeIf { draft.current.reminder() == null }
                            else -> null
                        }
                    if (asking == null) turning(if (page == "reminder") "remind" else page)
                }

                override fun mutate(change: String) = mutating(change)

                override fun toggleList() {
                    if (draft.current.rows("items").any { it.checked }) asking = Asking.Convert
                    else view.convert()
                }

                override fun fold(on: Boolean) {
                    folded = on
                    memory.edit { putBoolean(folding, on) }
                }

                override fun finish() =
                    draft.update(content = false) { put("reminder", reminder()?.completed()) }

                override fun createLabel(name: String) = book.create(name)
            }
        val media =
            open.media?.takeIf { it.note == note.id }
                ?: EditorMedia(account, open.viewModelScope, note.id)
        open.media = media
        EditorView(look, draft, media, LinkCards(account, note.id), notices, events).also {
            view = it
        }
    }

    val page =
        EditorPage(
            before,
            book.labels,
            account.user,
            shares = account.setting("sharingEnabled") && !note.optBoolean("locked"),
            view.media.lengths,
            view.media.reading,
            view.links.shown,
            folded,
            reminderTime(remember(note) { listOf(note) }),
            stage.full,
        )
    fun show() {
        draft.apart = account.setting("moveCheckedToBottom")
        draft.addToBottom = account.setting("addItemsToBottom")
        view.show(page)
        stage.fill = view.color
    }
    // At once: in a coroutine it would undo what has been typed by the time that runs.
    DisposableEffect(note) {
        draft.accept(note, account::itemId)
        onDispose {}
    }
    DisposableEffect(view) {
        open.draft = draft
        draft.save = { note, before -> saving(note, before) }
        draft.changed = view::render
        draft.here = view::caret
        view.media.say = { view.say(it) }
        val fresh = new && start == null && view.editable
        view.rests = new && start != null && view.editable && stage.board != null
        if (fresh && !note.isList) draft.caret = Caret(Caret.BODY, 0)
        if (kept != null) {
            draft.caret = open.caret
            view.list.rows.restore(open.place)
        }
        show()
        if (kept != null) view.find.restore(open.search)
        if (fresh && note.isList && note.rows("items").isEmpty()) draft.begin()
        stage.enter(view.root)
        val shortcuts = (activity as? MainActivity)?.shortcuts
        shortcuts?.note = view::press
        onDispose {
            shortcuts?.note = null
            draft.save = { _, _ -> }
            draft.changed = {}
            draft.here = { null }
            view.media.say = null
            if (!activity.isChangingConfigurations) open.draft = null
            view.leave()
            stage.leave(view.root)
        }
    }
    SideEffect { show() }
    val begun = view.media.drawing == null && draft.current.rows("attachments").isNotEmpty()
    LaunchedEffect(begun) { if (begun && view.rests) view.begin() }
    // By the time of its disposal the system has taken the view down, and the focus with it.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        open.caret = view.caret()
        open.place = view.list.rows.place()
        open.search = view.find.save()
        view.bars.settle()
    }
    val html = draft.current.optString("bodyHtml")
    if (account.setting("richLinkPreviews")) LaunchedEffect(html) { view.links.read(html) }

    PredictiveBackHandler { events ->
        var first: BackEventCompat? = null
        try {
            events.collect { event -> stage.hold(event, first ?: event.also { first = it }) }
            returning()
        } catch (e: CancellationException) {
            stage.release()
            throw e
        }
    }
    BackHandler(view.bars.formatting) { view.bars.formatting = false }
    BackHandler(view.find.open) { view.find.close() }
    BackHandler(view.suggestions.open) { view.suggestions.close() }

    MediaScreens(
        view.media,
        draft.current,
        view.editable,
        start,
        toggleList = view.events::toggleList,
        mix = { view.convert(keepText = true) },
        append = draft::append,
        say = view::say,
        notices,
        look,
        over = stage.over,
    )
    val permitting by rememberUpdatedState(permit)
    val sheets = remember { EditorSheets(view, account, { asking = it }) { permitting() } }
    val popup = remember { lazy { NotePopup(look) } }
    val done = { asking = null }
    when (val now = asking) {
        null -> Unit
        Asking.Convert ->
            KeepDialog(
                title = null,
                message = stringResource(R.string.ed_delete_checked),
                confirm = stringResource(R.string.ed_keep),
                act = { view.convert() },
                decline = stringResource(R.string.delete),
                refuse = { view.convert(keepChecked = false) },
                close = done,
            )
        Asking.Link -> view.field?.let { AskForLink(it::link, done) }
        Asking.Send -> AskHowToSend(look, turning, done)
        else ->
            key(now) {
                // Keep has those of a new note in the color of the note, not in that of a sheet.
                val usual = if (new) colorSurface else colorSurfaceContainerLow
                val fill = noteTint(draft.current, look.dark)
                val rows = sheets.rows(now)
                if (popups)
                    ShowPopup(
                        popup.value,
                        rows,
                        fill,
                        wide = now == Asking.Colors,
                        { view.bars.corner(now) },
                        done,
                    )
                else ShowSheet(look, rows, fill ?: look.themeColor(usual), done)
            }
    }
}

/** Asks where the selected text is to lead. */
@Composable
private fun AskForLink(link: (String) -> Unit, close: () -> Unit) {
    var url by remember { mutableStateOf("https://") }
    val address = url.toUri()
    KeepDialog(
        title = stringResource(R.string.ed_link),
        confirm = stringResource(R.string.ed_add),
        act = { link(url) },
        close = close,
        enabled = address.scheme in setOf("http", "https") && !address.host.isNullOrEmpty(),
    ) {
        OutlinedTextField(url, { url = it }, singleLine = true)
    }
}
