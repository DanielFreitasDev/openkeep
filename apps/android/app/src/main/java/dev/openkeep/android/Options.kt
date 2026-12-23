package dev.openkeep.android

import android.content.Intent
import android.provider.CalendarContract
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Options(
    page: String,
    account: Account,
    notes: List<JSONObject>,
    book: LabelBook,
    deleteLabel: (String) -> Unit,
    logout: () -> Unit,
    save: (JSONObject) -> Unit,
    mutate: (String) -> Unit,
    menu: (String) -> Unit,
    runRemote: (() -> Unit) -> Unit,
) {
    val c = LocalContext.current
    val resources = androidx.compose.ui.platform.LocalResources.current
    val permit = rememberReminderPermit()
    val n = notes.firstOrNull()
    val path = "/api/notes/" + n?.id
    var value by remember(page) { mutableStateOf("") }
    fun dismiss() = menu("")
    fun update(field: String, data: Any) {
        notes.forEach { save(it.cloneNote().put(field, data)) }
        dismiss()
    }
    fun remind(reminder: JSONObject) {
        permit()
        if (n?.reminder()?.asksFor(reminder) == true) dismiss() else update("reminder", reminder)
    }
    val kind = page.substringBefore("/")
    if (kind == "collab" && n != null) {
        CollaboratorEditor(account, n) { runRemote {} }
        return
    }
    if (kind == "confirmTrash") {
        // Keep confirms before moving notes to the trash and says when they will be purged, or
        // what becomes of the ones that other people have too.
        val days = Account.prefs(c).getInt("trash_retention_days", 7)
        val (shared, alone) = notes.partition { it.rows("collaborators").size > 1 }
        val warning =
            when {
                shared.isEmpty() -> R.plurals.trash_note_warning
                alone.isEmpty() && shared.none { it.optString("role") == "owner" } ->
                    R.plurals.leave_note_warning
                else -> R.plurals.trash_shared_note_warning
            }
        var asking by remember { mutableStateOf(false) }
        KeepDialog(
            title = pluralStringResource(R.plurals.delete_note_title, notes.size),
            message = pluralStringResource(warning, notes.size, days),
            confirm = stringResource(R.string.delete),
            act = {
                asking = notes.any { it.reminder() != null }
                if (asking) menu("trashReminders") else mutate("trash")
            },
            close = { if (!asking) dismiss() },
        )
        return
    }
    if (kind == "trashReminders") {
        KeepDialog(
            title = pluralStringResource(R.plurals.trash_reminders_title, notes.size),
            message = pluralStringResource(R.plurals.trash_reminders_message, notes.size),
            confirm = stringResource(R.string.delete_note_only),
            act = { mutate("trash") },
            decline = stringResource(R.string.delete_both),
            refuse = { mutate("trash/reminders") },
            close = ::dismiss,
        )
        return
    }
    if (kind == "color") {
        PickColor(notes, { mutate("color/$it") }, ::dismiss)
        return
    }
    if (kind == "remind") {
        if (n == null) return
        PickReminder(n, account.hours(), ::remind, { menu("deleteReminder") }, ::dismiss)
        return
    }
    if (kind == "deleteReminder") {
        KeepDialog(
            title = stringResource(R.string.delete_task),
            message = stringResource(R.string.delete_task_message),
            confirm = stringResource(R.string.delete),
            act = { update("reminder", JSONObject.NULL) },
            close = ::dismiss,
        )
        return
    }
    if (kind == "purge" || kind == "purgeThis") {
        // Keep asks in other words in an open note, and in neither case under a title.
        KeepDialog(
            title = null,
            message =
                if (kind == "purgeThis") stringResource(R.string.purge_this)
                else pluralStringResource(R.plurals.purge_ask, notes.size),
            confirm = stringResource(R.string.delete),
            act = { mutate("purge") },
            close = ::dismiss,
        )
        return
    }
    if (kind in setOf("copy", "window", "markdown", "snooze", "calendar")) {
        LaunchedEffect(Unit) {
            if (n == null) return@LaunchedEffect dismiss()
            when (kind) {
                "copy" -> copyNote(n, account, path, save, runRemote, ::dismiss)
                "snooze" ->
                    runRemote {
                        val until = java.time.Instant.now().plusSeconds(3600)
                        val snooze = obj("until" to until.toString())
                        account.request("POST", "$path/reminder/snooze", snooze)
                    }
                "window" -> {
                    c.startActivity(noteWindow(c, n))
                    dismiss()
                }
                "markdown" -> {
                    copyMarkdown(c, n)
                    dismiss()
                }
                else -> {
                    // Not every device has a calendar.
                    n.reminder()?.let { runCatching { c.startActivity(calendarEvent(n, it)) } }
                    dismiss()
                }
            }
        }
        return
    }
    val label = book.labels.find { it.id == page.substringAfter("/") }
    if (kind == "renameLabel" && label != null) {
        RenameLabel(label, book, ::dismiss)
        return
    }
    if (kind == "deleteLabel" && label != null) {
        DeleteLabel(label, book, { deleteLabel(label.id) }, ::dismiss)
        return
    }
    if (kind == "emptyTrash") {
        KeepDialog(
            title = stringResource(R.string.empty_trash_title),
            message = stringResource(R.string.empty_trash_message),
            confirm = stringResource(R.string.empty_trash),
            act = { runRemote { account.request("POST", "/api/notes/trash/empty") } },
            close = ::dismiss,
        )
        return
    }
    KeepSheet(::dismiss, MaterialTheme.colorScheme.surfaceContainerLow) {
        Column(
            Modifier.fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp)
                .padding(top = 8.dp) // Keep's last row sits right on the navigation bar
        ) {
            @Composable
            fun option(id: Int, action: () -> Unit) {
                val icon =
                    when (id) {
                        R.string.logout -> Icons.AutoMirrored.Outlined.Logout
                        R.string.auth_accounts -> Icons.Outlined.ManageAccounts
                        R.string.settings -> KeepIcons.settings
                        R.string.restore -> KeepIcons.restore
                        else -> null
                    }
                Row(
                    Modifier.fillMaxWidth()
                        .clickable(role = Role.Button, onClick = action)
                        .heightIn(min = 48.76.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(24.dp),
                ) {
                    if (icon != null)
                        Icon(icon, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(
                        stringResource(id),
                        style = keepStyle(16f),
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                }
            }
            when (page.substringBefore("/")) {
                "account" -> {
                    Text(account.email, style = MaterialTheme.typography.titleMedium)
                    Text(account.url)
                    Text(
                        "OpenKeep " + BuildConfig.VERSION_NAME,
                        style = MaterialTheme.typography.labelMedium,
                    )
                    HorizontalDivider(Modifier.padding(vertical = 12.dp))
                    option(R.string.auth_accounts) { menu("accounts") }
                    option(R.string.settings) { menu("settings") }
                    option(R.string.logout) {
                        dismiss()
                        logout()
                    }
                }
                "docs" -> DocCopies(account, notes, ::dismiss)
                "summarize",
                "title" ->
                    if (n != null) {
                        var error by remember { mutableStateOf(false) }
                        LaunchedEffect(path, page) {
                            try {
                                value =
                                    withContext(Dispatchers.IO) {
                                        account.sync()
                                        JSONObject(
                                                account.request(
                                                    "POST",
                                                    "$path/ai",
                                                    obj("action" to page),
                                                )
                                            )
                                            .getString("text")
                                    }
                            } catch (e: Exception) {
                                error = true
                            }
                        }
                        if (error) Text(stringResource(R.string.service))
                        else if (value.isBlank()) CircularProgressIndicator()
                        else {
                            Text(value)
                            option(R.string.save) {
                                if (page == "title") update("title", value)
                                else
                                    update(
                                        "bodyHtml",
                                        n.optString("bodyHtml") +
                                            "<p>" +
                                            android.text.Html.escapeHtml(value) +
                                            "</p>",
                                    )
                            }
                        }
                    }
                "history" -> {
                    var versions by remember { mutableStateOf<List<JSONObject>?>(null) }
                    var chosen by remember { mutableStateOf("") }
                    LaunchedEffect(path) {
                        versions =
                            withContext(Dispatchers.IO) {
                                runCatching {
                                        JSONArray(account.request("GET", "$path/versions"))
                                            .entriesList()
                                    }
                                    .getOrDefault(emptyList())
                            }
                    }
                    if (versions == null) CircularProgressIndicator()
                    else if (versions!!.isEmpty()) Text(stringResource(R.string.none))
                    versions?.forEach { v ->
                        Text(
                            v.getString("createdAt"),
                            Modifier.fillMaxWidth().clickable { chosen = v.id }.padding(14.dp),
                        )
                        if (chosen == v.id)
                            option(R.string.restore) {
                                runRemote {
                                    account.request("POST", "$path/versions/${v.id}/restore")
                                }
                            }
                    }
                }
            }
        }
    }
}

/** Copies each of [notes] to a Google document and offers to open the copies. */
@Composable
private fun DocCopies(account: Account, notes: List<JSONObject>, dismiss: () -> Unit) {
    val context = LocalContext.current
    val copies = remember { mutableStateMapOf<String, android.net.Uri>() }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        try {
            withContext(Dispatchers.IO) { account.sync() }
            for (note in notes) copies[note.id] =
                withContext(Dispatchers.IO) {
                    val path = "/api/notes/" + note.id + "/google-docs"
                    val answer = JSONObject(account.request("POST", path))
                    android.net.Uri.parse(answer.getString("url"))
                }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        }
    }
    for (note in notes) {
        val copy = copies[note.id] ?: continue
        if (copy.scheme != "https" || copy.host != "docs.google.com") continue
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                note.optString("title").ifBlank { copy.toString() },
                Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = keepStyle(16f),
            )
            TextButton({
                context.startActivity(Intent(Intent.ACTION_VIEW, copy))
                dismiss()
            }) {
                Text(stringResource(R.string.ed_open))
            }
        }
    }
    if (failed) Text(stringResource(R.string.service))
    else if (copies.size < notes.size) CircularProgressIndicator()
}

/** Has the system open the note in a window next to this one. */
private fun noteWindow(c: android.content.Context, note: JSONObject) =
    Intent(c, MainActivity::class.java)
        .setAction(Intent.ACTION_VIEW)
        .setData("openkeep://note/${note.id}".toUri())
        .addFlags(
            Intent.FLAG_ACTIVITY_NEW_DOCUMENT or
                Intent.FLAG_ACTIVITY_MULTIPLE_TASK or
                Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT
        )

/** What has the user let the app show reminders, where the system asks for that. */
@Composable
internal fun rememberReminderPermit(): () -> Unit {
    val ask =
        androidx.activity.compose.rememberLauncherForActivityResult(
            androidx.activity.result.contract.ActivityResultContracts.RequestPermission()
        ) {}
    return {
        if (android.os.Build.VERSION.SDK_INT >= 33)
            ask.launch(android.Manifest.permission.POST_NOTIFICATIONS)
    }
}

/** Asks the device's calendar for an event at the time of the [reminder] of [note]. */
private fun calendarEvent(note: JSONObject, reminder: JSONObject) =
    Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI).apply {
        val start = java.time.Instant.parse(reminder.getString("remindAt")).toEpochMilli()
        putExtra(CalendarContract.Events.TITLE, note.optString("title"))
        putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
        putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, reminder.optBoolean("allDay"))
        if (!reminder.isNull("rrule"))
            putExtra(CalendarContract.Events.RRULE, reminder.getString("rrule"))
    }

private fun copyMarkdown(c: android.content.Context, n: JSONObject) {
    val text = buildString {
        if (n.optString("title").isNotEmpty()) appendLine("# " + n.optString("title"))
        appendLine(n.plain())
        n.rows("items").forEach { row ->
            if (row.optInt("indent") == 1) append("  ")
            append(if (row.optBoolean("checked")) "- [x] " else "- [ ] ")
            appendLine(row.optString("text"))
        }
    }
    c.getSystemService(android.content.ClipboardManager::class.java)
        .setPrimaryClip(android.content.ClipData.newPlainText("OpenKeep", text))
}

private fun copyNote(
    n: JSONObject,
    account: Account,
    path: String,
    save: (JSONObject) -> Unit,
    runRemote: (() -> Unit) -> Unit,
    dismiss: () -> Unit,
) {
    val copy = n.cloneNote().put("id", java.util.UUID.randomUUID().toString())
    if (n.rows("attachments").isEmpty()) {
        copy.put("collaborators", JSONArray()).put("role", "owner").remove("position")
        copy.rows("items").forEach { it.put("id", java.util.UUID.randomUUID().toString()) }
        save(copy)
        dismiss()
    } else runRemote { account.request("POST", "$path/copy") }
}
