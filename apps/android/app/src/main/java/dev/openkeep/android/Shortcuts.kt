package dev.openkeep.android

import android.content.Context
import android.content.res.Configuration.HARDKEYBOARDHIDDEN_NO
import android.content.res.Configuration.KEYBOARD_QWERTY
import android.view.KeyEvent
import android.view.KeyEvent.META_ALT_ON
import android.view.KeyEvent.META_CTRL_ON
import android.view.KeyEvent.META_SHIFT_ON
import android.view.KeyboardShortcutGroup
import android.view.KeyboardShortcutInfo
import android.view.inputmethod.InputMethodManager
import androidx.annotation.StringRes

/**
 * Hands the keys of a keyboard to the open note or to the board, which know Keep's shortcuts. Those
 * work with Ctrl; most letters do by themselves too, as long as no field waits for text.
 */
internal class Shortcuts {
    /** What an open drawing makes of a key. The note under it does not hear of any. */
    var drawing: ((KeyEvent) -> Boolean)? = null

    /** What the open note makes of a key; false when it means nothing there. */
    var note: ((KeyEvent) -> Boolean)? = null

    var board: ((KeyEvent) -> Boolean)? = null

    /** Whether a screen is over the note, which can then only be closed, together with it. */
    var covered = false

    fun press(event: KeyEvent): Boolean {
        if (event.action != KeyEvent.ACTION_DOWN || event.repeatCount > 0) return false
        drawing?.let {
            return it(event)
        }
        val closes =
            event.keyCode == KeyEvent.KEYCODE_ESCAPE ||
                event.keyCode == KeyEvent.KEYCODE_ENTER && event.isCtrlPressed
        if (covered && !closes) return false
        return note?.invoke(event) == true || board?.invoke(event) == true
    }
}

/** Whether a keyboard is at hand. */
internal val Context.hasKeyboard
    get() =
        resources.configuration.run {
            keyboard == KEYBOARD_QWERTY && hardKeyboardHidden == HARDKEYBOARDHIDDEN_NO
        }

/** Whether a letter without Ctrl is a shortcut rather than text. */
internal val Context.lettersAct
    get() = hasKeyboard && !getSystemService(InputMethodManager::class.java).isAcceptingText

/** What Android's help page lists for this app: Keep's list. */
internal fun Context.shortcutHelp(): List<KeyboardShortcutGroup> {
    val alone = if (lettersAct) 0 else META_CTRL_ON
    fun key(@StringRes name: Int, code: Int, meta: Int = META_CTRL_ON) =
        KeyboardShortcutInfo(getString(name), code, meta)
    fun group(@StringRes name: Int, vararg keys: KeyboardShortcutInfo) =
        KeyboardShortcutGroup(getString(name), keys.asList())
    return listOf(
        group(
            R.string.keys_common,
            key(R.string.keys_select_all, KeyEvent.KEYCODE_A),
            key(R.string.keys_cut, KeyEvent.KEYCODE_X),
            key(R.string.keys_copy, KeyEvent.KEYCODE_C),
            key(R.string.keys_paste, KeyEvent.KEYCODE_V),
            key(R.string.keys_undo, KeyEvent.KEYCODE_Z),
            key(R.string.keys_redo, KeyEvent.KEYCODE_Y),
        ),
        group(
            R.string.keys_navigation,
            key(R.string.keys_next_note, KeyEvent.KEYCODE_J, alone),
            key(R.string.keys_previous_note, KeyEvent.KEYCODE_K, alone),
            key(R.string.keys_note_down, KeyEvent.KEYCODE_J, alone or META_SHIFT_ON),
            key(R.string.keys_note_up, KeyEvent.KEYCODE_K, alone or META_SHIFT_ON),
            key(R.string.keys_next_item, KeyEvent.KEYCODE_O),
            key(R.string.keys_previous_item, KeyEvent.KEYCODE_P),
            key(R.string.keys_item_down, KeyEvent.KEYCODE_O, META_CTRL_ON or META_SHIFT_ON),
            key(R.string.keys_item_up, KeyEvent.KEYCODE_P, META_CTRL_ON or META_SHIFT_ON),
            key(R.string.keys_drawer, KeyEvent.KEYCODE_M),
            key(R.string.keys_full_screen, KeyEvent.KEYCODE_T, META_CTRL_ON or META_SHIFT_ON),
            key(R.string.keys_resize, KeyEvent.KEYCODE_COMMA, META_CTRL_ON or META_SHIFT_ON),
            key(R.string.keys_resize, KeyEvent.KEYCODE_PERIOD, META_CTRL_ON or META_SHIFT_ON),
        ),
        group(
            R.string.keys_application,
            *listOfNotNull(
                    key(R.string.keys_new_note, KeyEvent.KEYCODE_N),
                    if (lettersAct) key(R.string.keys_new_note, KeyEvent.KEYCODE_C, 0) else null,
                    key(R.string.keys_new_list, KeyEvent.KEYCODE_L, alone),
                    key(R.string.keys_help, KeyEvent.KEYCODE_SLASH, alone or META_SHIFT_ON),
                    key(R.string.keys_search, KeyEvent.KEYCODE_SLASH, alone),
                    key(R.string.keys_feedback, KeyEvent.KEYCODE_2, alone or META_SHIFT_ON),
                )
                .toTypedArray(),
        ),
        group(
            R.string.keys_actions,
            key(R.string.keys_archive, KeyEvent.KEYCODE_E, alone),
            key(R.string.keys_trash, KeyEvent.KEYCODE_D, alone),
            key(R.string.keys_pin, KeyEvent.KEYCODE_F, if (lettersAct) 0 else META_ALT_ON),
            key(R.string.keys_open, KeyEvent.KEYCODE_ENTER, 0),
            key(R.string.keys_select, KeyEvent.KEYCODE_ENTER, META_SHIFT_ON),
            key(R.string.keys_select, KeyEvent.KEYCODE_X, 0),
            key(R.string.keys_layout, KeyEvent.KEYCODE_G),
        ),
        group(
            R.string.keys_editor,
            key(R.string.keys_finish, KeyEvent.KEYCODE_ENTER),
            key(R.string.keys_find, KeyEvent.KEYCODE_F),
            key(R.string.keys_checkboxes, KeyEvent.KEYCODE_8, META_CTRL_ON or META_SHIFT_ON),
            key(R.string.keys_indent, KeyEvent.KEYCODE_RIGHT_BRACKET),
            key(R.string.keys_dedent, KeyEvent.KEYCODE_LEFT_BRACKET),
            key(R.string.keys_bold, KeyEvent.KEYCODE_B),
            key(R.string.keys_italic, KeyEvent.KEYCODE_I),
            key(R.string.keys_underline, KeyEvent.KEYCODE_U),
        ),
    )
}
