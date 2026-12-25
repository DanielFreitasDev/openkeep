package dev.openkeep.android

import android.view.KeyEvent

/** Carries out the shortcut a keyboard sent, if it is one an open note has a use for. */
internal fun EditorView.press(event: KeyEvent): Boolean {
    val ctrl = event.isCtrlPressed
    val shift = event.isShiftPressed
    val act = ctrl || look.lettersAct
    return when (event.keyCode) {
        KeyEvent.KEYCODE_ESCAPE -> carryOut { events.close() }
        KeyEvent.KEYCODE_ENTER ->
            when {
                ctrl -> carryOut { events.close() }
                root.rootView.findFocus()?.isClickable == true || !editable -> false
                else -> carryOut { write() }
            }
        KeyEvent.KEYCODE_D -> act && available && carryOut { events.mutate("trash") }
        KeyEvent.KEYCODE_E -> act && available && carryOut { events.mutate("archive") }
        KeyEvent.KEYCODE_8 -> ctrl && shift && editable && carryOut { events.toggleList() }
        KeyEvent.KEYCODE_O,
        KeyEvent.KEYCODE_P -> {
            val down = event.keyCode == KeyEvent.KEYCODE_O
            ctrl && if (shift) editable && move(down) else step(down)
        }
        KeyEvent.KEYCODE_LEFT_BRACKET,
        KeyEvent.KEYCODE_RIGHT_BRACKET ->
            ctrl && editable && indent(event.keyCode == KeyEvent.KEYCODE_RIGHT_BRACKET)
        KeyEvent.KEYCODE_F -> ctrl && carryOut { find.open() }
        KeyEvent.KEYCODE_T -> ctrl && shift && page.full != null && carryOut { events.up() }
        KeyEvent.KEYCODE_B -> ctrl && mark("strong")
        KeyEvent.KEYCODE_I -> ctrl && mark("em")
        KeyEvent.KEYCODE_U -> ctrl && mark("u")
        // The fields know how to undo as well, but only for themselves.
        KeyEvent.KEYCODE_Y -> ctrl && carryOut { if (editable) draft.step(back = false) }
        KeyEvent.KEYCODE_Z -> ctrl && carryOut { if (editable) draft.step(back = !shift) }
        else -> false
    }
}

private inline fun carryOut(act: () -> Unit): Boolean {
    act()
    return true
}

/** Gives what is selected or typed next a mark, or takes it away. */
private fun EditorView.mark(name: String): Boolean {
    val field = field?.takeIf { it.rich && editable } ?: return false
    field.toggle(name)
    return true
}
