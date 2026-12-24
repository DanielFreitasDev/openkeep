package dev.openkeep.android

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.core.view.updatePaddingRelative
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.StaggeredGridLayoutManager
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Asks what a widget is to show: first whose notes, if there are several accounts, and then which.
 * The measurements, colors and wording are Keep's, unless a comment says so.
 */
class WidgetSetup : AppCompatActivity() {
    private val widget by lazy {
        intent.getIntExtra(
            AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID,
        )
    }

    /** The class of the widget, unless there is no such widget of this app. */
    private val kind by lazy {
        AppWidgetManager.getInstance(this).getAppWidgetInfo(widget)?.provider?.className
    }
    private lateinit var page: View
    private lateinit var list: RecyclerView

    /** The key of the account that was chosen. */
    private var account: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        val dark = isDark
        setTheme(boardTheme(dark))
        // Keep's page for a single note does not lie on the color of the device.
        theme.dress(dark, dynamic = kind != NoteWidget::class.java.name)
        layoutInflater.factory2 = BoardFactory
        if (savedInstanceState != null) runBlocking { KeepFonts.await(applicationContext) }
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED, answer())
        if (kind == null) return finish()
        account = savedInstanceState?.getString(ACCOUNT)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).run {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        // Nobody is to be led to choose by another app that covers this one.
        window.decorView.filterTouchesWhenObscured = true
        lifecycleScope.launch {
            KeepFonts.await(applicationContext)
            val accounts = withContext(Dispatchers.IO) { Account.saved(applicationContext) }
            if (accounts.isEmpty()) {
                finish(RESULT_OK)
                startActivity(Intent(this@WidgetSetup, MainActivity::class.java))
                return@launch
            }
            lay(BoardContext(this@WidgetSetup, dark))
            val known = accounts.find { it.key == account } ?: accounts.singleOrNull()
            if (known != null) ask(known) else ask(accounts)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(ACCOUNT, account)
    }

    private fun lay(look: BoardContext) {
        page = LayoutInflater.from(look).inflate(R.layout.widget_setup, null)
        setContentView(page)
        list = page.findViewById(R.id.setup_list)
        page.findViewById<TextView>(R.id.setup_help).keepType(16f)
        page.findViewById<View>(R.id.setup_cancel).setOnClickListener { finish() }
        ViewCompat.setOnApplyWindowInsetsListener(page) { _, insets ->
            val taken = insets.edges
            page.updatePadding(left = taken.left, top = taken.top, right = taken.right)
            list.updatePadding(bottom = taken.bottom)
            // The bar over the list keeps away from the top once more, as in the reference.
            insets
        }
        // Nobody else asks for them when a view comes this late.
        ViewCompat.requestApplyInsets(page)
    }

    private fun entitle(@StringRes title: Int) {
        page.findViewById<MaterialToolbar>(R.id.setup_toolbar).write(getString(title), 22f)
        ViewCompat.setAccessibilityPaneTitle(page, getString(title))
    }

    private fun ask(accounts: List<Account>) {
        entitle(R.string.widget_choose_account)
        val ways = accounts.map { Choice(it.address(accounts)) { ask(it) } }.sortedBy { it.name }
        list.layoutManager = LinearLayoutManager(this)
        list.adapter = Choices(ways)
    }

    private fun ask(chosen: Account) {
        account = chosen.key
        when (kind) {
            QuickWidget::class.java.name -> choose(WidgetChoice(chosen.key))
            NoteWidget::class.java.name -> lifecycleScope.launch { askForNote(chosen) }
            else -> lifecycleScope.launch { askForNotes(chosen) }
        }
    }

    private suspend fun askForNotes(account: Account) {
        val labels =
            withContext(Dispatchers.IO) {
                account.db.labels().arranged(byHand = account.setting("openkeepExtras"))
            }
        fun way(name: String, @DrawableRes icon: Int, choice: WidgetChoice) =
            Choice(name, icon) { choose(choice) }
        val all = WidgetChoice(account.key, WidgetChoice.ALL)
        val pinned = WidgetChoice(account.key, WidgetChoice.PINNED)
        entitle(R.string.widget_choose_notes)
        list.layoutManager = LinearLayoutManager(this)
        list.adapter =
            Choices(
                listOf(
                    way(getString(R.string.widget_all), R.drawable.board_lightbulb, all),
                    way(getString(R.string.widget_pinned), R.drawable.board_pin, pinned),
                ) +
                    labels.map {
                        val choice = WidgetChoice.ofLabel(account.key, it.id)
                        way(it.name, R.drawable.board_label, choice)
                    }
            )
    }

    private suspend fun askForNote(account: Account) {
        entitle(R.string.widget_choose_note)
        page.findViewById<View>(R.id.setup_help).isVisible = true
        val (sections, labels) =
            withContext(Dispatchers.IO) {
                account.offered() to account.db.labels().associate { it.id to it.name }
            }
        val rows =
            sections.flatMap { section ->
                val heading = if (section.title == null) null else section.heading(resources)
                listOfNotNull(heading) + section.notes.map { BoardRow.Note(it) }
            }
        val grid = Account.prefs(this).getBoolean("grid", true)
        val columns = if (grid) resources.getInteger(R.integer.board_columns) else 1
        val look = CardLook(account, isDark, labels)
        list.layoutManager = StaggeredGridLayoutManager(columns, RecyclerView.VERTICAL)
        list.addItemDecoration(BoardSpacing(resources.getDimensionPixelSize(R.dimen.board_gap)))
        list.adapter = Cards(rows, look) { choose(WidgetChoice(account.key, it.id)) }
        if (rows.isNotEmpty()) return
        list.isVisible = false
        page.findViewById<View>(R.id.setup_nothing).isVisible = true
        page
            .findViewById<TextView>(R.id.setup_nothing_text)
            .keepType(resources.getInteger(R.integer.setup_nothing_text).toFloat(), display = true)
        page.findViewById<View>(R.id.setup_open).setOnClickListener {
            startActivity(boardIntent(this, account.key))
            finish()
        }
    }

    private fun choose(choice: WidgetChoice) {
        val c = applicationContext
        choice.save(c, widget)
        Widgets.enqueue { Widgets.draw(c, intArrayOf(widget)) }
        finish(RESULT_OK)
    }

    /** What the launcher gets to know: which widget this was about. */
    private fun answer() = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)

    private fun finish(result: Int) {
        setResult(result, answer())
        finish()
    }

    /** What one of the buttons in the list stands for. */
    private class Choice(
        val name: String,
        @param:DrawableRes val icon: Int = 0,
        val choose: () -> Unit,
    )

    private class Choices(private val all: List<Choice>) :
        RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        override fun getItemCount() = all.size

        override fun onCreateViewHolder(parent: ViewGroup, type: Int): RecyclerView.ViewHolder =
            object :
                RecyclerView.ViewHolder(
                    LayoutInflater.from(parent.context)
                        .inflate(R.layout.widget_setup_row, parent, false)
                ) {}

        override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
            val choice = all[position]
            val button = holder.itemView as MaterialButton
            button.text = choice.name
            button.setOnClickListener { choice.choose() }
            if (choice.icon == 0) return
            button.setIconResource(choice.icon)
            button.gravity = Gravity.START
            val side = button.resources.getDimensionPixelSize(R.dimen.setup_row_icon)
            button.updatePaddingRelative(start = side)
        }
    }

    private class Cards(
        private val rows: List<BoardRow>,
        private val look: CardLook,
        private val choose: (JSONObject) -> Unit,
    ) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        override fun getItemCount() = rows.size

        override fun getItemViewType(position: Int) =
            if (rows[position] is BoardRow.Note) R.layout.board_card else R.layout.board_heading

        override fun onCreateViewHolder(parent: ViewGroup, type: Int) =
            // What is around the notes has the colors of the device, but not the notes.
            boardRow(type, parent, BoardContext(parent.context, look.dark, dynamic = false))

        override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
            when (val row = rows[position]) {
                is BoardRow.Note -> {
                    (holder as NoteHolder).bind(row.note, look)
                    holder.card.setOnClickListener { choose(row.note) }
                }
                is BoardRow.Heading -> (holder.itemView as TextView).show(row, position == 0)
                else -> Unit
            }
        }
    }

    private companion object {
        const val ACCOUNT = "account"
    }
}

/** Asks from a widget what kind of note to make. Only the dialog shows, over the home screen. */
class AddNote : AppCompatActivity() {
    private var dialog: AlertDialog? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        val dark = isDark
        setTheme(if (dark) R.style.ClearTheme_Dark else R.style.ClearTheme_Light)
        super.onCreate(savedInstanceState)
        lifecycleScope.launch {
            KeepFonts.await(applicationContext)
            // This dialog is in Keep's own colors, not in those of the device.
            ask(BoardContext(this@AddNote, dark, dynamic = false))
        }
    }

    private fun ask(look: BoardContext) {
        val ways =
            listOf(
                Way(R.drawable.widget_words, R.string.widget_add_text) { make("text") },
                Way(R.drawable.board_list, R.string.widget_add_list) { make("list") },
                Way(R.drawable.board_voice, R.string.widget_add_audio) { make("audio") },
                Way(R.drawable.board_drawing, R.string.widget_add_drawing) { make("draw") },
                Way(R.drawable.board_image, R.string.widget_add_photo) { make("camera") },
            )
        dialog =
            look.offer(ways, R.string.widget_add).also {
                it.setOnDismissListener { finish() }
                it.show()
                it.dress()
            }
    }

    private fun make(kind: String) =
        startActivity(newNoteIntent(this, kind, intent.data?.account, intent.data?.label))

    override fun onDestroy() {
        super.onDestroy()
        // It closes when the screen is turned, but then it comes back.
        dialog?.setOnDismissListener(null)
        dialog?.dismiss()
    }
}
