package dev.openkeep.android

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Keep's "Collaborators" screen: close, the title and Save in the bar; the people on the note
 * (avatar and address); then a "Person or email to share with" field with the email keyboard open.
 * Addresses typed are added on Save. OpenKeep extra: a person may be added as a viewer.
 */
@Composable
internal fun CollaboratorEditor(account: Account, note: JSONObject, close: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val owner = note.optString("role") == "owner"
    var people by remember { mutableStateOf(note.rows("collaborators")) }
    var pending by remember { mutableStateOf(listOf<Pair<String, Boolean>>()) }
    var field by remember { mutableStateOf("") }
    var failed by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    fun queue() {
        val email = field.trim()
        if (
            '@' !in email ||
                pending.any { it.first == email } ||
                people.any { it.optString("email") == email }
        )
            return
        pending = pending + (email to false)
        field = ""
    }
    fun saveAll() {
        queue()
        scope.launch {
            val ok =
                withContext(Dispatchers.IO) {
                    runCatching {
                            for ((email, viewer) in pending) account.request(
                                "POST",
                                "/api/notes/${note.id}/collaborators",
                                obj(
                                    "email" to email,
                                    "role" to if (viewer) "viewer" else "collaborator",
                                ),
                            )
                        }
                        .isSuccess
                }
            if (ok) close() else failed = true
        }
    }
    Dialog(
        close,
        DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Column(
            Modifier.fillMaxSize()
                .background(colors.surface)
                .safeDrawingPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
        ) {
            Row(
                Modifier.fillMaxWidth().height(64.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.size(56.dp).clickable(role = Role.Button, onClick = close),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        KeepIcons.close,
                        stringResource(R.string.cancel),
                        tint = colors.onSurfaceVariant,
                    )
                }
                Text(
                    stringResource(R.string.collab_title),
                    Modifier.weight(1f).padding(start = 4.dp),
                    style = keepStyle(18f, display = true),
                    color = colors.onSurfaceVariant,
                )
                TextButton(::saveAll) {
                    Text(
                        stringResource(R.string.save),
                        style = keepStyle(14f, 500),
                        color = colors.primary,
                    )
                }
            }
            @Composable
            fun person(
                email: String,
                name: String,
                removable: (() -> Unit)?,
                extra: (@Composable () -> Unit)? = null,
            ) {
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 64.4.dp)
                        .padding(start = 16.dp, end = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(56.dp), contentAlignment = Alignment.Center) {
                        Box(
                            Modifier.size(48.dp).background(colors.secondaryContainer, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                email.take(1).lowercase(),
                                style = keepStyle(24f),
                                color = colors.onSecondaryContainer,
                            )
                        }
                    }
                    Column(Modifier.weight(1f).padding(start = 16.dp)) {
                        Text(
                            email,
                            style = keepStyle(16f, 500),
                            color = colors.onSurface,
                            maxLines = 1,
                        )
                        if (name.isNotBlank())
                            Text(
                                name,
                                style = keepStyle(14f),
                                color = colors.onSurfaceVariant,
                                maxLines = 1,
                            )
                        extra?.invoke()
                    }
                    if (removable != null)
                        IconButton(removable) {
                            Icon(
                                KeepIcons.close,
                                stringResource(R.string.remove),
                                tint = colors.onSurfaceVariant,
                            )
                        }
                }
            }
            people.forEach { p ->
                val canRemove = owner && p.optString("role") != "owner"
                person(
                    p.optString("email"),
                    if (p.optString("role") == "owner" && p.optString("email") != account.email)
                        stringResource(R.string.owner)
                    else "",
                    if (canRemove)
                        ({
                            val userId = p.optString("userId")
                            scope.launch {
                                val ok =
                                    withContext(Dispatchers.IO) {
                                        runCatching {
                                                account.request(
                                                    "DELETE",
                                                    "/api/notes/${note.id}/collaborators/$userId",
                                                )
                                            }
                                            .isSuccess
                                    }
                                if (ok)
                                    people = people.filterNot { it.optString("userId") == userId }
                                else failed = true
                            }
                        })
                    else null,
                )
            }
            pending.forEachIndexed { index, (email, viewer) ->
                person(email, "", { pending = pending.filterIndexed { i, _ -> i != index } }) {
                    Row(
                        Modifier.clickable(role = Role.Checkbox) {
                            pending =
                                pending.mapIndexed { i, e ->
                                    if (i == index) e.first to !e.second else e
                                }
                        },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(viewer, null, Modifier.size(32.dp))
                        Text(
                            stringResource(R.string.collab_viewer),
                            style = keepStyle(14f),
                            color = colors.onSurfaceVariant,
                        )
                    }
                }
            }
            if (owner || people.isEmpty())
                Row(
                    Modifier.fillMaxWidth().height(56.dp).padding(start = 16.dp, end = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(56.dp), contentAlignment = Alignment.Center) {
                        Box(
                            Modifier.size(48.dp).border(1.dp, colors.outlineVariant, CircleShape),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                KeepIcons.personAddFilled,
                                null,
                                Modifier.size(24.dp),
                                tint = colors.onSurfaceVariant,
                            )
                        }
                    }
                    BasicTextField(
                        field,
                        { field = it },
                        Modifier.weight(1f).padding(start = 16.dp).focusRequester(focus),
                        singleLine = true,
                        textStyle = keepStyle(16f).copy(color = colors.onSurface),
                        cursorBrush = SolidColor(colors.primary),
                        keyboardOptions =
                            KeyboardOptions(
                                keyboardType = KeyboardType.Email,
                                imeAction = ImeAction.Done,
                            ),
                        keyboardActions = KeyboardActions(onDone = { queue() }),
                        decorationBox = { inner ->
                            Box {
                                if (field.isEmpty())
                                    Text(
                                        stringResource(R.string.collab_hint),
                                        style = keepStyle(16f),
                                        color = colors.onSurfaceVariant,
                                    )
                                inner()
                            }
                        },
                    )
                }
            if (failed)
                Text(
                    stringResource(R.string.ed_error),
                    Modifier.padding(16.dp),
                    color = colors.error,
                )
        }
    }
    LaunchedEffect(Unit) { if (owner || people.isEmpty()) runCatching { focus.requestFocus() } }
}
