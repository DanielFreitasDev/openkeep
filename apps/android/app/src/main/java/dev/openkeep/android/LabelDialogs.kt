package dev.openkeep.android

import android.view.LayoutInflater
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.TextView
import androidx.annotation.StringRes
import androidx.appcompat.app.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.core.view.isInvisible
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONObject

/** Asks for a new name for [label]. The dialog stays for as long as the name will not do. */
@Composable
internal fun RenameLabel(label: JSONObject, book: LabelBook, close: () -> Unit) {
    val context = boardContext()
    var typed by rememberSaveable { mutableStateOf(label.name) }
    val body = remember { LayoutInflater.from(context).inflate(R.layout.labels_rename, null) }
    val field: EditText = remember { body.findViewById(R.id.labels_field) }
    val dialog = remember {
        val error: TextView = body.findViewById(R.id.labels_error)
        fun complain(@StringRes objection: Int?) {
            error.isInvisible = objection == null
            if (objection != null) error.setText(objection)
        }
        val dialog =
            MaterialAlertDialogBuilder(context)
                .setTitle(R.string.rename_label)
                .setView(body)
                .setPositiveButton(R.string.rename, null)
                .setNegativeButton(R.string.cancel, null)
                .create()
        fun save() {
            val name = typed.trim()
            val objection = if (name == label.name) null else book.labels.objection(name, label.id)
            if (objection != null) return complain(objection)
            if (name != label.name) book.rename(label.id, name)
            dialog.dismiss()
        }
        error.keepType(13f, tracking = CAPTION_TRACKING)
        field.keepType(16f, contextual = false)
        field.setText(typed)
        field.filters =
            arrayOf(NameLimit { full -> complain(if (full) R.string.label_long else null) })
        field.doAfterTextChanged { typed = it.toString() }
        field.setOnEditorActionListener { _, action, _ ->
            (action == EditorInfo.IME_ACTION_DONE).also { if (it) save() }
        }
        dialog.setOnShowListener {
            // A listener of the button's own keeps the dialog from closing before the name is good.
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener { save() }
        }
        dialog
    }
    ShowDialog(dialog, close)
    LaunchedEffect(Unit) {
        field.setSelection(field.length())
        Typing.start(field)
    }
}

/** Asks before [delete] runs. Labels under [label] go with it, which Keep does not have. */
@Composable
internal fun DeleteLabel(
    label: JSONObject,
    book: LabelBook,
    delete: () -> Unit,
    close: () -> Unit,
) {
    val alone = remember { book.labels.within(label.id).size == 1 }
    KeepDialog(
        title = stringResource(if (alone) R.string.delete_label_title else R.string.delete_label),
        message = stringResource(R.string.delete_label_message),
        confirm = stringResource(R.string.delete),
        act = delete,
        close = close,
    )
}
