package dev.openkeep.android

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.annotation.ColorInt
import androidx.annotation.IdRes
import androidx.annotation.RequiresApi
import androidx.core.content.edit
import androidx.core.net.toUri
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONArray
import org.json.JSONObject

/**
 * What a widget is to show of the account with that key: the note [what], several of its notes, or
 * nothing at all if the widget only makes new ones.
 */
internal data class WidgetChoice(val account: String, val what: String = "") {
    val label: String?
        get() = if (what.startsWith(LABEL)) what.removePrefix(LABEL) else null

    /** Whether it is about several notes. */
    val several
        get() = what == ALL || what == PINNED || label != null

    /** Keeps the choice for a [widget]. It begins with the account, which signing out goes by. */
    fun save(c: Context, widget: Int) =
        Account.prefs(c).edit { putString("$CHOICE$widget", "$account/$what") }

    companion object {
        const val ALL = "all"
        const val PINNED = "pinned"
        const val CHOICE = "widget-"
        private const val LABEL = "label:"

        fun ofLabel(account: String, id: String) = WidgetChoice(account, LABEL + id)

        fun parse(text: String) =
            WidgetChoice(text.substringBefore('/'), text.substringAfter('/', ""))

        fun of(c: Context, widget: Int) =
            Account.prefs(c).getString("$CHOICE$widget", null)?.let(::parse)
    }
}

/** The notes that may be shown outside of the app. */
private fun Account.open() =
    db.notes().filterNot { it.optBoolean("locked") || it.optBoolean("purge") }

/** What the board shows of these notes, or [place], whatever order was chosen for the app. */
internal fun Account.offered(place: BoardPlace = BoardPlace(R.string.notes)) =
    open().listed(place, NoteOrder.CUSTOM, ascending = false).filter {
        it.title != R.string.archive
    }

/** The notes that [choice] is about, in the order they have on the board. */
internal fun Account.chosen(choice: WidgetChoice): List<JSONObject> {
    if (!choice.several) return open().filter { it.id == choice.what && it.isNull("trashedAt") }
    val label = choice.label
    val sections = if (label == null) offered() else offered(BoardPlace(R.string.labels, label))
    return sections
        .flatMap { it.notes }
        .filter { choice.what != WidgetChoice.PINNED || it.optBoolean("pinned") }
}

/** Shows notes that the widget was set up for, or all of them. */
class NotesWidget : Widget()

/** Makes new notes. */
class QuickWidget : Widget()

/** Shows a single note, whose items can be checked in it. */
class NoteWidget : Widget() {
    override fun onReceive(c: Context, intent: Intent) {
        val account = intent.data?.account
        val note = intent.data?.lastPathSegment
        val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)
        when (intent.action) {
            OPEN -> if (note != null) c.startActivity(noteIntent(c, note, account))
            FOLD ->
                later {
                    Account.prefs(c).edit { putBoolean("$FOLDED$widget", !isFolded(c, widget)) }
                    Widgets.draw(c, intArrayOf(widget))
                }
            CHECK ->
                later {
                    val item = intent.getStringExtra(ITEM)
                    val owner = Account.saved(c).find { it.key == account }
                    if (note != null && item != null) owner?.check(note, item)
                }
            else -> super.onReceive(c, intent)
        }
    }

    /** Checks an item, or unchecks it, the way the editor does. */
    private fun Account.check(id: String, item: String) {
        val seen = db.notes().find { it.id == id } ?: return
        val note = seen.cloneNote()
        val list = Checklist(note.rows("items").toMutableList(), setting("moveCheckedToBottom"))
        val now = list.items.find { it.id == item }?.checked
        if (now == null || !note.isWritable) return
        list.check(item, !now)
        save(note.put("items", JSONArray(list.items)), seen)
        announce()
        Widgets.refresh(context)
    }

    internal companion object {
        const val OPEN = "dev.openkeep.widget.OPEN"
        const val FOLD = "dev.openkeep.widget.FOLD"
        const val CHECK = "dev.openkeep.widget.CHECK"
        const val ITEM = "item"

        /** Whether the checked items of the note in this widget are out of sight. */
        fun isFolded(c: Context, widget: Int) = Account.prefs(c).getBoolean("$FOLDED$widget", false)
    }
}

/** What is kept of a widget besides its choice. */
private const val FOLDED = "folded-"

/** Whether it takes changes from the user of this device. */
private val JSONObject.isWritable
    get() = optString("role") != "viewer" && isNull("trashedAt")

/** What the three widgets have in common. */
sealed class Widget : AppWidgetProvider() {
    override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) = later {
        Widgets.draw(c, ids)
    }

    override fun onAppWidgetOptionsChanged(
        c: Context,
        manager: AppWidgetManager,
        id: Int,
        options: Bundle,
    ) = later { Widgets.draw(c, intArrayOf(id)) }

    override fun onDeleted(c: Context, ids: IntArray) =
        Account.prefs(c).edit {
            for (id in ids) {
                remove("${WidgetChoice.CHOICE}$id")
                remove("$FOLDED$id")
            }
        }

    /** Has [work] done away from the app's screen, and the system wait for it. */
    protected fun later(work: () -> Unit) {
        val waiting: PendingResult? = goAsync()
        Widgets.enqueue {
            try {
                work()
            } finally {
                waiting?.finish()
            }
        }
    }
}

/** Draws the widgets. The measurements, colors and wording are Keep's, unless a comment says so. */
internal object Widgets {
    /** A widget shows so many notes at most, and then the way to the others. */
    const val NOTES_MAX = 25
    private val kinds =
        listOf(NotesWidget::class.java, QuickWidget::class.java, NoteWidget::class.java)
    private val worker = Executors.newSingleThreadExecutor()
    private val waiting = AtomicBoolean()

    /** What each widget was last drawn from. */
    private val drawn = HashMap<Int, Any>()

    fun enqueue(work: () -> Unit) = worker.execute(work)

    /** [refresh]es as soon as there is time to, once for all who ask until then. */
    fun refreshSoon(c: Context) {
        val context = c.applicationContext
        if (!waiting.getAndSet(true))
            enqueue {
                waiting.set(false)
                refresh(context)
            }
    }

    /** Has the widgets show what is new. Those for which nothing is stay as they are. */
    fun refresh(c: Context) {
        val manager = AppWidgetManager.getInstance(c)
        val ids = kinds.flatMap { manager.getAppWidgetIds(ComponentName(c, it)).asList() }
        draw(c, ids.toIntArray(), anew = false)
    }

    /** Draws these widgets, unless nothing changed for them and it need not be done [anew]. */
    @Synchronized
    fun draw(c: Context, ids: IntArray, anew: Boolean = true) {
        if (ids.isEmpty()) return
        val accounts = Account.saved(c)
        for (id in ids) draw(c, id, accounts, anew)
    }

    private fun draw(c: Context, id: Int, accounts: List<Account>, anew: Boolean) {
        val manager = AppWidgetManager.getInstance(c)
        val info = manager.getAppWidgetInfo(id) ?: return
        val kind = info.provider.className
        var choice = WidgetChoice.of(c, id)
        var account = accounts.find { it.key == choice?.account }
        // Notes that nobody chose, or whose account is gone, give way to those of the one in use.
        if (account == null && kind == NotesWidget::class.java.name && choice?.several != false) {
            account = accounts.find { it.key == Account.active(c) }
            if (account != null)
                choice = WidgetChoice(account.key, WidgetChoice.ALL).also { it.save(c, id) }
        }
        val label = choice?.label
        if (account != null && label != null && account.db.labels().none { it.id == label }) {
            Account.prefs(c).edit { remove("${WidgetChoice.CHOICE}$id") }
            choice = null
        }
        val notes =
            if (account == null || choice == null || choice.what.isEmpty()) emptyList()
            else account.chosen(choice).take(NOTES_MAX + 1)
        // Up to Android 11 the colors of a single note do not turn with the device by themselves.
        val now = listOf(kind, choice, account?.look(notes), NoteWidget.isFolded(c, id), c.isNight)
        if (!anew && drawn[id] == now) return
        drawn[id] = now

        val maker = WidgetMaker(c, id, info)
        val alone = kind == NoteWidget::class.java.name || choice?.several == false
        val views =
            when {
                kind == QuickWidget::class.java.name ->
                    if (account == null) maker.unset()
                    else maker.sized { maker.quick(it, account.key) }
                account == null || choice == null || alone && notes.isEmpty() ->
                    if (alone) maker.sized(maker::unsetNote) else maker.unset()
                alone -> maker.note(notes.single(), account)
                else -> maker.sized { maker.notes(it, choice) }
            }
        manager.updateAppWidget(id, views)
        manager.notifyAppWidgetViewDataChanged(id, R.id.widget_list)
    }

    /** All that shows of [notes] in a widget. */
    private fun Account.look(notes: List<JSONObject>) =
        notes.map { note ->
            val pictures =
                note.rows("attachments").filter { it.isPicture }.map { file(it).lastModified() }
            note.toString() to pictures
        } to setting("moveCheckedToBottom")
}

/** Builds the widget with that id, but for the rows of its list, which [WidgetService] has. */
private class WidgetMaker(
    private val c: Context,
    private val id: Int,
    private val info: AppWidgetProviderInfo,
) {
    /** Has [build] make the widget for every size in which it may be shown. */
    fun sized(build: (SizeF) -> RemoteViews): RemoteViews {
        val options = AppWidgetManager.getInstance(c).getAppWidgetOptions(id)
        if (Build.VERSION.SDK_INT >= 31) {
            @Suppress("DEPRECATION") // What took its place fails on Android 13 for some types.
            val sizes =
                options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
            // No widget can be made of more than this many.
            if (!sizes.isNullOrEmpty()) return RemoteViews(sizes.take(16).associateWith(build))
        }
        val density = c.resources.displayMetrics.density
        fun size(width: String, height: String) =
            SizeF(
                options.getInt(width).toFloat().takeIf { it > 0 } ?: (info.minWidth / density),
                options.getInt(height).toFloat().takeIf { it > 0 } ?: (info.minHeight / density),
            )
        val wide =
            size(
                AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH,
                AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT,
            )
        val high =
            size(
                AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,
                AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT,
            )
        return RemoteViews(build(wide), build(high))
    }

    private fun layout(layout: Int) = RemoteViews(c.packageName, layout)

    /** Has a touch on [view] open what [intent] leads to. */
    private fun RemoteViews.opens(@IdRes view: Int, intent: Intent) =
        setOnClickPendingIntent(view, PendingIntent.getActivity(c, 0, intent, FLAGS))

    /** Has the list ask [WidgetService] for its rows, whose touches go where [goes] says. */
    private fun RemoteViews.lists(goes: PendingIntent) {
        // The launcher tells one list from another by the address alone.
        val rows = Intent(c, WidgetService::class.java).setData("openkeep://widget/$id".toUri())
        setRemoteAdapter(R.id.widget_list, rows)
        setPendingIntentTemplate(R.id.widget_list, goes)
    }

    /** Asks for what the widget cannot do without. */
    fun unset() = layout(R.layout.widget_unset).apply { opens(R.id.widget_unset, setup()) }

    private fun setup() =
        Intent(c, WidgetSetup::class.java)
            .setData("openkeep://widget/$id".toUri())
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)

    fun unsetNote(size: SizeF) =
        layout(R.layout.widget_note_empty).apply {
            opens(R.id.widget_unset, setup())
            val room = size.width >= DRAWING_DP && size.height >= DRAWING_DP
            setViewVisibility(R.id.widget_drawing, if (room) View.VISIBLE else View.GONE)
        }

    fun notes(size: SizeF, choice: WidgetChoice): RemoteViews {
        val wide = c.pixels(size.width) >= c.resources.getDimensionPixelSize(R.dimen.widget_wide)
        val roomy = wide && c.pixels(size.height) >= c.pixels(LOW_DP)
        return layout(if (roomy) R.layout.widget_notes else R.layout.widget_notes_small).apply {
            val app =
                Intent(c, MainActivity::class.java)
                    .setAction(Intent.ACTION_VIEW)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            lists(PendingIntent.getActivity(c, 0, app, TEMPLATE_FLAGS))
            setEmptyView(R.id.widget_list, R.id.widget_none)
            opens(R.id.widget_add, addNoteIntent(c, choice.account, choice.label))
        }
    }

    fun note(note: JSONObject, account: Account) =
        layout(R.layout.widget_note).apply {
            fill(c, android.R.id.background, note)
            // Before Android 12 nothing would cut it off at the round corners.
            val scene =
                if (Build.VERSION.SDK_INT < 31) null else scenePicture(note.optString("background"))
            if (scene != null) setImageViewResource(R.id.widget_scene, scene)
            setViewVisibility(R.id.widget_scene, if (scene == null) View.GONE else View.VISIBLE)
            val touched = Intent(c, NoteWidget::class.java)
            lists(PendingIntent.getBroadcast(c, 0, touched, TEMPLATE_FLAGS))
            opens(R.id.widget_open, noteIntent(c, note.id, account.key))
        }

    fun quick(size: SizeF, account: String): RemoteViews {
        val width = c.pixels(size.width)
        val height = c.pixels(size.height)
        val flower = Build.VERSION.SDK_INT >= 31 && minOf(width, height) >= c.pixels(FLOWER_DP)
        if (!flower && width < c.pixels(NARROW_DP))
            return layout(R.layout.widget_quick_small).apply {
                opens(android.R.id.background, boardIntent(c, account))
                opens(R.id.widget_add, addNoteIntent(c, account))
            }
        val views =
            layout(
                when {
                    flower -> R.layout.widget_quick_flower
                    height > c.pixels(SHORT_DP) -> R.layout.widget_quick
                    else -> R.layout.widget_quick_short
                }
            )
        views.opens(R.id.widget_text, newNoteIntent(c, "text", account))
        views.opens(R.id.widget_list, newNoteIntent(c, "list", account))
        views.opens(R.id.widget_audio, newNoteIntent(c, "audio", account))
        views.opens(R.id.widget_draw, newNoteIntent(c, "draw", account))
        views.opens(R.id.widget_camera, newNoteIntent(c, "camera", account))
        if (flower) views.unfold(minOf(width, height).toFloat())
        else {
            val last = if (width >= c.pixels(WIDE_DP)) View.VISIBLE else View.GONE
            views.setViewVisibility(R.id.widget_gap, last)
            views.setViewVisibility(R.id.widget_camera, last)
        }
        return views
    }

    /** Makes the flower as large as [side] and its parts in proportion. */
    @RequiresApi(31)
    private fun RemoteViews.unfold(side: Float) {
        fun size(@IdRes view: Int, pixels: Float) {
            setViewLayoutWidth(view, pixels, TypedValue.COMPLEX_UNIT_PX)
            setViewLayoutHeight(view, pixels, TypedValue.COMPLEX_UNIT_PX)
        }
        val middle = side * 26 / 100
        size(android.R.id.background, side)
        size(R.id.widget_text_back, middle)
        size(R.id.widget_text, maxOf(middle, c.pixels(48f).toFloat()))
        val icons =
            listOf(
                R.id.widget_text_icon,
                R.id.widget_list_icon,
                R.id.widget_audio_icon,
                R.id.widget_draw_icon,
                R.id.widget_camera_icon,
            )
        for (icon in icons) size(icon, side * 13 / 100)
    }

    private companion object {
        const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

        /** The launcher adds to these which row was touched. */
        val TEMPLATE_FLAGS =
            PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0

        /** From this height on there is the usual room around notes, if the width allows it. */
        const val LOW_DP = 250f

        /** From this size on a widget without a note has a drawing. */
        const val DRAWING_DP = 120f

        /** From these widths on there is a button for four kinds of notes, and for all of them. */
        const val NARROW_DP = 240f
        const val WIDE_DP = 296f

        /** Up to this height the buttons have no color around them. */
        const val SHORT_DP = 72f

        /** As wide and as high as this, the buttons form a flower. */
        const val FLOWER_DP = 144f
    }
}

/**
 * Gives [view] the color of [note]. One without a color has those of a [plain] note by day and by
 * night, or else looks like the widget itself.
 */
internal fun RemoteViews.fill(
    c: Context,
    @IdRes view: Int,
    note: JSONObject,
    plain: Pair<Int, Int>? = null,
) {
    val day = noteTint(note, dark = false) ?: plain?.first
    val night = noteTint(note, dark = true) ?: plain?.second
    if (Build.VERSION.SDK_INT < 31) {
        // Only a picture can take a color here. It lies under all else.
        val fill = (if (c.isNight) night else day) ?: c.getColor(R.color.widget_background)
        setInt(R.id.widget_card, "setColorFilter", fill)
    } else if (day == null || night == null)
        setColorStateListAttr(view, TINT, android.R.attr.colorBackground)
    else setColorStateList(view, TINT, ColorStateList.valueOf(day), ColorStateList.valueOf(night))
}

private const val TINT = "setBackgroundTintList"

/** Writes the text [view] in one color by [day] and in another by [night]. */
internal fun RemoteViews.ink(
    c: Context,
    @IdRes view: Int,
    @ColorInt day: Int,
    @ColorInt night: Int,
) =
    if (Build.VERSION.SDK_INT >= 31) setColorInt(view, "setTextColor", day, night)
    else setTextColor(view, if (c.isNight) night else day)
