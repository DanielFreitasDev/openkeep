package dev.openkeep.android

import android.content.Intent
import android.provider.CalendarContract
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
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
    val permission =
        androidx.activity.compose.rememberLauncherForActivityResult(
            androidx.activity.result.contract.ActivityResultContracts.RequestPermission()
        ) {}
    val n = notes.firstOrNull()
    val path = "/api/notes/" + n?.id
    var value by remember(page) { mutableStateOf("") }
    fun dismiss() = menu("")
    fun update(field: String, data: Any) {
        notes.forEach { save(it.cloneNote().put(field, data)) }
        dismiss()
    }
    fun remind(reminder: JSONObject) {
        if (android.os.Build.VERSION.SDK_INT >= 33)
            permission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        if (n?.reminder()?.asksFor(reminder) == true) dismiss() else update("reminder", reminder)
    }
    // Sheets as the reference draws them: 28 dp top corners, no handle, the note's own color
    // for note actions, 48.76 dp rows with the icon at 24 dp and 16 sp text at 72 dp.
    val kind = page.substringBefore("/")
    val listPage = kind in setOf("noteMore", "noteExtras")
    val noteScoped = notes.size == 1 && (listPage || kind == "palette" || kind == "find")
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
    // Keep's quick choices are for a note without a reminder. Later on it goes straight here.
    if (kind == "remind" || kind == "reminder" && n?.reminder() != null) {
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
    if (kind == "copy") {
        LaunchedEffect(Unit) {
            if (n != null) copyNote(n, account, path, save, runRemote, ::dismiss)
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
    KeepSheet(::dismiss, sheetColor(if (noteScoped) n else null)) {
        Column(
            Modifier.fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = if (listPage) 0.dp else 24.dp)
                .padding(top = 8.dp) // Keep's last row sits right on the navigation bar
        ) {
            @Composable
            fun option(id: Int, action: () -> Unit) {
                val icon =
                    when (id) {
                        R.string.delete -> KeepIcons.delete
                        R.string.ed_archive -> KeepIcons.archive
                        R.string.ed_unarchive -> KeepIcons.unarchive
                        R.string.labels -> KeepIcons.label
                        R.string.palette -> KeepIcons.palette
                        R.string.ed_reminder,
                        R.string.ed_reminder_menu -> KeepIcons.addAlert
                        R.string.rem_pick -> KeepIcons.schedule
                        R.string.search_note -> KeepIcons.search
                        R.string.new_window -> Icons.AutoMirrored.Outlined.OpenInNew
                        R.string.copy -> KeepIcons.contentCopy
                        R.string.markdown -> Icons.Outlined.ContentPaste
                        R.string.collab,
                        R.string.ed_collaborator -> KeepIcons.personAdd
                        R.string.share -> KeepIcons.share
                        R.string.history -> Icons.Outlined.History
                        R.string.extras -> Icons.Outlined.AutoAwesome
                        R.string.help_feedback -> KeepIcons.help
                        R.string.logout -> Icons.AutoMirrored.Outlined.Logout
                        R.string.auth_accounts -> Icons.Outlined.ManageAccounts
                        R.string.settings -> KeepIcons.settings
                        R.string.restore -> KeepIcons.restore
                        R.string.purge -> KeepIcons.deleteForever
                        else -> null
                    }
                Row(
                    Modifier.fillMaxWidth()
                        .clickable(role = Role.Button, onClick = action)
                        .heightIn(min = 48.76.dp)
                        .padding(horizontal = if (listPage) 24.dp else 0.dp),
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
                "palette" -> {
                    // Measured on the reference: 24 dp side inset, "Color" and "Background"
                    // headings, 48 dp swatches 14.5 dp apart, 64 dp thumbnails 12 dp apart, a 2 dp
                    // primary ring and a 16 dp check badge on the chosen one.
                    val scheme = MaterialTheme.colorScheme
                    val names = stringArrayResource(R.array.color_names)
                    val backgrounds = stringArrayResource(R.array.background_names)
                    val dark = scheme.surface.luminance() < .5f
                    @Composable
                    fun swatch(
                        size: androidx.compose.ui.unit.Dp,
                        chosen: Boolean,
                        description: String,
                        pick: () -> Unit,
                        content: @Composable BoxScope.() -> Unit,
                    ) {
                        Box(
                            Modifier.size(size)
                                .selectable(chosen, role = Role.RadioButton, onClick = pick)
                                .semantics { contentDescription = description }
                        ) {
                            Box(
                                Modifier.matchParentSize()
                                    .clip(CircleShape)
                                    .border(
                                        if (chosen) 2.dp else 1.dp,
                                        if (chosen) scheme.primary else scheme.outline,
                                        CircleShape,
                                    ),
                                contentAlignment = Alignment.Center,
                                content = content,
                            )
                            if (chosen)
                                Box(
                                    Modifier.align(Alignment.TopEnd)
                                        .size(16.dp)
                                        .background(scheme.primary, CircleShape),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        KeepIcons.check,
                                        null,
                                        Modifier.size(12.dp),
                                        tint = scheme.onPrimary,
                                    )
                                }
                        }
                    }
                    Text(
                        stringResource(R.string.ed_color_heading),
                        style = keepStyle(16f),
                        color = scheme.onSurface,
                    )
                    Row(
                        Modifier.horizontalScroll(rememberScrollState())
                            .padding(top = 12.dp, bottom = 24.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.5.dp),
                    ) {
                        colors.forEachIndexed { index, color ->
                            val chosen = notes.all { it.optString("color", "default") == color }
                            swatch(
                                48.dp,
                                chosen,
                                stringResource(
                                    if (chosen) R.string.ed_color_swatch_selected
                                    else R.string.ed_color_swatch,
                                    names[index],
                                ),
                                { update("color", color) },
                            ) {
                                Box(
                                    Modifier.matchParentSize()
                                        .background(
                                            if (index == 0) scheme.surface
                                            else noteColor(obj("color" to color))
                                        )
                                )
                                if (index == 0)
                                    Icon(
                                        KeepIcons.formatColorReset,
                                        null,
                                        tint = scheme.onSurfaceVariant,
                                    )
                            }
                        }
                    }
                    Text(
                        stringResource(R.string.ed_background_heading),
                        style = keepStyle(16f),
                        color = scheme.onSurface,
                    )
                    Row(
                        Modifier.horizontalScroll(rememberScrollState())
                            .padding(start = 6.dp, top = 10.dp, bottom = 26.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        art.forEachIndexed { index, name ->
                            val chosen = notes.all { it.optString("background", "none") == name }
                            swatch(
                                64.dp,
                                chosen,
                                stringResource(R.string.ed_theme_swatch, backgrounds[index]),
                                { update("background", name) },
                            ) {
                                val tint = artThumb[name]
                                Box(
                                    Modifier.matchParentSize()
                                        .background(
                                            if (tint == null) scheme.surface
                                            else Color(if (dark) tint.second else tint.first)
                                        )
                                )
                                val drawing = BackgroundArt[name]
                                if (drawing == null)
                                    Icon(
                                        KeepIcons.imageNotSupported,
                                        null,
                                        Modifier.size(28.dp),
                                        tint = scheme.onSurfaceVariant,
                                    )
                                else
                                    Icon(
                                        drawing,
                                        null,
                                        Modifier.size(28.dp),
                                        tint = if (dark) Color(0xb3e8eaed) else Color(0x9e202124),
                                    )
                            }
                        }
                    }
                }
                "reminder" -> {
                    // Keep's sheet: "Remind me later", then Later today (or Tomorrow evening),
                    // Tomorrow morning and next week's weekday, each with its time, then "Pick a
                    // date & time".
                    val (morning, _, evening) = account.hours()
                    val now = java.time.LocalDateTime.now()
                    val today = now.toLocalDate()
                    val quick = buildList {
                        if (now < today.atTime(evening))
                            add(stringResource(R.string.rem_later_today) to today.atTime(evening))
                        else
                            add(
                                stringResource(R.string.rem_tomorrow_evening) to
                                    today.plusDays(1).atTime(evening)
                            )
                        add(
                            stringResource(R.string.rem_tomorrow_morning) to
                                today.plusDays(1).atTime(morning)
                        )
                        add(
                            stringArrayResource(R.array.next_days)[today.dayOfWeek.ordinal] to
                                today.plusWeeks(1).atTime(morning)
                        )
                    }
                    val clock =
                        java.time.format.DateTimeFormatter.ofLocalizedTime(
                            java.time.format.FormatStyle.SHORT
                        )
                    Row(
                        Modifier.padding(top = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Icon(
                            KeepIcons.notifications,
                            null,
                            tint = MaterialTheme.colorScheme.primary,
                        )
                        Text(
                            stringResource(R.string.rem_title),
                            style = keepStyle(18f, 500),
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                    }
                    Text(
                        stringResource(R.string.rem_subtitle),
                        Modifier.padding(top = 4.dp, bottom = 16.dp),
                        style = keepStyle(16f),
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    for ((name, at) in quick) {
                        Row(
                            Modifier.fillMaxWidth()
                                .clickable(role = Role.Button) {
                                    remind(
                                        ReminderPlan(at.toLocalDate(), at.toLocalTime()).reminder()
                                    )
                                }
                                .height(48.76.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(24.dp),
                        ) {
                            Icon(
                                KeepIcons.schedule,
                                null,
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                name,
                                Modifier.weight(1f),
                                style = keepStyle(16f),
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                            Text(
                                clock.format(at),
                                style = keepStyle(16f),
                                color = MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                    option(R.string.rem_pick) { menu("remind") }
                }
                "find" ->
                    if (n != null) {
                        OutlinedTextField(
                            value,
                            { value = it },
                            label = { Text(stringResource(R.string.search_note)) },
                        )
                        val lines =
                            listOf(n.optString("title")) +
                                n.plain().lines() +
                                n.rows("items").map { it.optString("text") }
                        val found = lines.filter { it.isNotBlank() && it.contains(value, true) }
                        if (found.isEmpty()) Text(stringResource(R.string.none))
                        found.forEach { Text(it, Modifier.padding(vertical = 8.dp)) }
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
                "noteMore" ->
                    if (n != null) {
                        Text(
                            editedLabel(n),
                            Modifier.fillMaxWidth()
                                .height(49.14.dp)
                                .padding(horizontal = 24.dp)
                                .wrapContentHeight(Alignment.CenterVertically),
                            style = keepStyle(16f, 500),
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        if (!n.isNull("trashedAt")) {
                            option(R.string.restore) { mutate("restore") }
                            option(R.string.purge) { menu("purgeThis") }
                        } else {
                            // Keep's current order: Reminder, Find in note, Make a copy, Send,
                            // Labels, Delete, Help & feedback (Collaborator is in the header).
                            val collaboratorInHeader =
                                account.setting("sharingEnabled") && !n.optBoolean("locked")
                            if (collaboratorInHeader)
                                option(R.string.ed_reminder_menu) { menu("reminder") }
                            if (!n.optBoolean("locked"))
                                option(R.string.search_note) { menu("find") }
                            option(R.string.copy) {
                                copyNote(n, account, path, save, runRemote, ::dismiss)
                            }
                            option(R.string.share) { menu("send") }
                            option(R.string.labels) { menu("labels") }
                            option(R.string.delete) { menu("confirmTrash") }
                            option(R.string.help_feedback) {
                                runCatching {
                                    c.startActivity(
                                        Intent(
                                            Intent.ACTION_VIEW,
                                            android.net.Uri.parse(
                                                resources.getString(R.string.help_url)
                                            ),
                                        )
                                    )
                                }
                                dismiss()
                            }
                            if (!n.optBoolean("locked"))
                                option(R.string.extras) { menu("noteExtras") }
                        }
                    }
                "noteExtras" ->
                    if (n != null) {
                        option(R.string.new_window) {
                            c.startActivity(
                                Intent(c, MainActivity::class.java)
                                    .setAction(Intent.ACTION_VIEW)
                                    .setData(android.net.Uri.parse("openkeep://note/" + n.id))
                                    .addFlags(
                                        Intent.FLAG_ACTIVITY_NEW_DOCUMENT or
                                            Intent.FLAG_ACTIVITY_MULTIPLE_TASK or
                                            Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT
                                    )
                            )
                            dismiss()
                        }
                        option(R.string.markdown) {
                            copyMarkdown(c, n)
                            dismiss()
                        }
                        option(R.string.history) { menu("history") }
                        if (n.optString("role") != "viewer") {
                            option(R.string.summary) { menu("summarize") }
                            option(R.string.suggest_title) { menu("title") }
                            option(R.string.doc_copy) { menu("docs") }
                        }
                        val reminder = n.reminder()
                        if (reminder != null) {
                            option(R.string.snooze_hour) {
                                runRemote {
                                    val until = java.time.Instant.now().plusSeconds(3600)
                                    val snooze = obj("until" to until.toString())
                                    account.request("POST", "$path/reminder/snooze", snooze)
                                }
                            }
                            val event = calendarEvent(n, reminder)
                            if (event.resolveActivity(c.packageManager) != null)
                                option(R.string.calendar) { c.startActivity(event) }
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

/** "Edited …" as the reference phrases it: just now, today's time, yesterday or a date. */
@Composable
internal fun editedLabel(note: JSONObject): String {
    val stamp =
        runCatching { java.time.Instant.parse(note.optString("updatedAt")) }.getOrNull()
            ?: return stringResource(R.string.ed_edited_now)
    val zone = java.time.ZoneId.systemDefault()
    val now = java.time.ZonedDateTime.now(zone)
    val at = stamp.atZone(zone)
    val time =
        java.time.format.DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT)
            .format(at)
    return when {
        java.time.Duration.between(stamp, now.toInstant()).seconds < 60 ->
            stringResource(R.string.ed_edited_now)
        at.toLocalDate() == now.toLocalDate() -> stringResource(R.string.ed_edited_today, time)
        at.toLocalDate() == now.toLocalDate().minusDays(1) ->
            stringResource(R.string.ed_edited_yesterday, time)
        else ->
            stringResource(
                R.string.ed_edited_before,
                java.time.format.DateTimeFormatter.ofPattern(
                        if (at.year == now.year) "MMM d" else "MMM d, yyyy"
                    )
                    .format(at),
            )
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
