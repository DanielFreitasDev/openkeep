package dev.openkeep.android

import android.app.Activity
import android.app.Dialog
import android.graphics.Typeface
import android.os.Bundle
import android.text.method.LinkMovementMethod
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.activity.compose.LocalActivity
import androidx.annotation.StringRes
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.graphics.luminance
import androidx.core.content.edit
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.children
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.materialswitch.MaterialSwitch

/** Shows [SettingsWindow] for as long as it is composed. */
@Composable
internal fun Settings(account: Account, changed: () -> Unit, close: () -> Unit) {
    val activity = checkNotNull(LocalActivity.current)
    val dark = MaterialTheme.colorScheme.surface.luminance() < .5f
    DisposableEffect(Unit) {
        val look = BoardContext(activity, dark, dynamic = false)
        val window = SettingsWindow(activity, look, account, changed)
        window.setOnCancelListener { close() }
        window.show()
        onDispose { window.dismiss() }
    }
}

/**
 * Keep's Settings: a window of its own that slides up over the board, in the app's static colors
 * even where the board has the device's. OpenKeep's own switches come last, under their heading.
 */
private class SettingsWindow(
    private val activity: Activity,
    private val look: BoardContext,
    private val account: Account,
    private val changed: () -> Unit,
) : Dialog(look, R.style.SettingsWindow) {
    private val prefs = Account.prefs(activity)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = layoutInflater.inflate(R.layout.settings, null)
        setContentView(root)
        window?.let {
            WindowCompat.setDecorFitsSystemWindows(it, false)
            WindowCompat.getInsetsController(it, it.decorView).apply {
                isAppearanceLightStatusBars = !look.dark
                isAppearanceLightNavigationBars = !look.dark
            }
        }
        val toolbar: MaterialToolbar = findViewById(R.id.settings_toolbar)
        toolbar.write(context.getString(R.string.settings), 18f)
        toolbar.setNavigationOnClickListener { cancel() }
        val scroll: View = findViewById(R.id.settings_scroll)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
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
            scroll.updatePadding(left = taken.left, right = taken.right, bottom = taken.bottom)
            insets
        }
        val rows: ViewGroup = findViewById(R.id.settings_rows)
        for (row in rows.children) when {
            row is MaterialSwitch -> row.keepType(14f)
            row.id == R.id.settings_quick_text_hint ->
                (row as TextView).keepType(
                    12f,
                    tracking = CAPTION_TRACKING,
                    style = Typeface.ITALIC,
                )
            row is TextView -> {
                row.keepType(24f, 500, display = true)
                ViewCompat.setAccessibilityHeading(row, true)
            }
        }
        ViewCompat.setAccessibilityPaneTitle(rows, toolbar.title)

        roaming(R.id.settings_add_to_bottom, "addItemsToBottom")
        roaming(R.id.settings_move_checked, "moveCheckedToBottom")
        roaming(R.id.settings_link_previews, "richLinkPreviews")
        prepareTheme()
        local(R.id.settings_quick_text, "quick_text")
        roaming(R.id.settings_sharing, "sharingEnabled")
        local(R.id.settings_compact, "compact")
        switch(R.id.settings_by_title, prefs.getInt("order", 0) == NoteOrder.TITLE) {
            val order = if (it) NoteOrder.TITLE else NoteOrder.CUSTOM
            prefs.edit { putInt("order", order).putBoolean("ascending", it) }
        }
    }

    private fun switch(id: Int, on: Boolean, set: (Boolean) -> Unit) =
        findViewById<MaterialSwitch>(id).run {
            isChecked = on
            jumpDrawablesToCurrentState()
            setOnCheckedChangeListener { _, value -> set(value) }
        }

    /** A setting that follows the account to its other devices. */
    private fun roaming(id: Int, name: String) =
        switch(id, account.setting(name)) {
            account.set(name, it)
            changed()
        }

    /** A setting that stays on this device. */
    private fun local(id: Int, name: String) =
        switch(id, prefs.getBoolean(name, false)) { prefs.edit { putBoolean(name, it) } }

    private fun prepareTheme() {
        val row: View = findViewById(R.id.settings_theme)
        row.findViewById<TextView>(R.id.settings_theme_title).keepType(14f)
        val name: TextView = row.findViewById(R.id.settings_theme_name)
        name.keepType(14f)
        name.setText(ThemeMode.of(prefs.getInt("mode", 0)).title)
        row.setOnClickListener {
            chooseTheme { mode ->
                name.setText(mode.title)
                prefs.edit { putInt("mode", mode.value) }
                // As Keep does. The new board brings this window along, in its new colors.
                activity.recreate()
            }
        }
    }

    private fun chooseTheme(choose: (ThemeMode) -> Unit) {
        val current = ThemeMode.of(prefs.getInt("mode", 0))
        val inflater = LayoutInflater.from(context)
        val help = inflater.inflate(R.layout.settings_theme_help, null) as TextView
        help.movementMethod = LinkMovementMethod.getInstance()
        val dialog =
            MaterialAlertDialogBuilder(context)
                .setTitle(R.string.choose_theme)
                .setSingleChoiceItems(
                    ThemeMode.entries.map { context.getString(it.title) }.toTypedArray(),
                    current.ordinal,
                ) { dialog, index ->
                    dialog.dismiss()
                    choose(ThemeMode.entries[index])
                }
                .setView(help)
                .setNegativeButton(R.string.cancel, null)
                .create()
        dialog.listView.setOnHierarchyChangeListener(
            object : ViewGroup.OnHierarchyChangeListener {
                override fun onChildViewAdded(list: View, row: View) =
                    (row as TextView).keepType(16f)

                override fun onChildViewRemoved(list: View, row: View) = Unit
            }
        )
        dialog.show()
        dialog.dress()
    }
}

/** Whether the app is light or dark, in the order Keep offers the choices. */
private enum class ThemeMode(val value: Int, @param:StringRes val title: Int) {
    Light(1, R.string.light),
    Dark(2, R.string.dark),
    System(0, R.string.system_mode);

    companion object {
        fun of(value: Int) = entries.first { it.value == value }
    }
}
