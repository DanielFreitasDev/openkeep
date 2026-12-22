package dev.openkeep.android

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.provider.CalendarContract
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringArrayResource
import androidx.compose.ui.semantics.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import java.time.ZonedDateTime
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Options(
    page: String,
    account: Account,
    notes: List<JSONObject>,
    labels: List<JSONObject>,
    mode: Int,
    theme: (Int) -> Unit,
    logout: () -> Unit,
    save: (JSONObject) -> Unit,
    mutate: (String) -> Unit,
    menu: (String) -> Unit,
    runRemote: (() -> Unit) -> Unit,
) {
    val c = LocalContext.current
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
    ModalBottomSheet(onDismissRequest = ::dismiss) {
        Column(
            Modifier.fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 22.dp, vertical = 8.dp)
        ) {
            @Composable
            fun option(id: Int, action: () -> Unit) {
                val icon = when (id) {
                    R.string.delete -> BoardIcons.trash
                    R.string.ed_archive -> BoardIcons.archive
                    R.string.ed_unarchive -> BoardIcons.unarchive
                    R.string.labels -> Icons.AutoMirrored.Outlined.Label
                    R.string.palette -> Icons.Outlined.Palette
                    R.string.ed_reminder -> BoardIcons.addReminder
                    R.string.search_note -> Icons.Outlined.Search
                    R.string.new_window -> Icons.AutoMirrored.Outlined.OpenInNew
                    R.string.copy -> Icons.Outlined.ContentCopy
                    R.string.markdown -> Icons.Outlined.ContentPaste
                    R.string.collab -> Icons.Outlined.PersonAdd
                    R.string.share -> Icons.Outlined.Share
                    R.string.history -> Icons.Outlined.History
                    R.string.extras -> Icons.Outlined.AutoAwesome
                    R.string.logout -> Icons.AutoMirrored.Outlined.Logout
                    R.string.auth_accounts -> Icons.Outlined.ManageAccounts
                    R.string.settings -> Icons.Outlined.Settings
                    else -> null
                }
                Row(
                    Modifier.fillMaxWidth().clickable(role=Role.Button,onClick=action)
                        .heightIn(min=52.dp).padding(vertical = 10.dp),
                    verticalAlignment=Alignment.CenterVertically,
                    horizontalArrangement=Arrangement.spacedBy(20.dp),
                ) {
                    if(icon!=null) Icon(icon,null,tint=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(stringResource(id),style=MaterialTheme.typography.bodyLarge)
                }
            }
            when (page.substringBefore("/")) {
                "emptyTrash" -> {
                    Text(stringResource(R.string.empty_confirm))
                    option(R.string.purge) {
                        runRemote { account.request("POST", "/api/notes/trash/empty") }
                    }
                    option(R.string.cancel, ::dismiss)
                }
                "label",
                "deleteLabel" -> {
                    val label = labels.find { it.id == page.substringAfter("/") }
                    if (label != null) {
                        if (page.startsWith("label/")) {
                            var title by
                                remember(label.id) { mutableStateOf(label.getString("name")) }
                            OutlinedTextField(
                                title,
                                { title = it },
                                label = { Text(stringResource(R.string.edit_label)) },
                            )
                            option(R.string.rename) {
                                runRemote {
                                    account.request(
                                        "PATCH",
                                        "/api/labels/" + label.id,
                                        obj("name" to title.trim()),
                                    )
                                }
                            }
                            option(R.string.delete) { menu("deleteLabel/" + label.id) }
                        } else {
                            Text(stringResource(R.string.delete_label))
                            option(R.string.delete) {
                                runRemote { account.request("DELETE", "/api/labels/" + label.id) }
                            }
                            option(R.string.cancel, ::dismiss)
                        }
                    }
                }
                "account" -> {
                    Text(account.email, style = MaterialTheme.typography.titleMedium)
                    Text(account.url)
                    Text(
                        "OpenKeep " + BuildConfig.VERSION_NAME,
                        style = MaterialTheme.typography.labelMedium,
                    )
                    HorizontalDivider(Modifier.padding(vertical=12.dp))
                    option(R.string.auth_accounts) { menu("accounts") }
                    option(R.string.settings) {menu("settings")}
                    option(R.string.logout) {
                        dismiss()
                        logout()
                    }
                }
                "settings" -> {
                    val prefs=Account.prefs(c)
                    var quick by remember { mutableStateOf(prefs.getBoolean("quick_text",false)) }
                    Text(stringResource(R.string.settings),style=MaterialTheme.typography.titleLarge)
                    Row(
                        Modifier.fillMaxWidth().toggleable(quick,role=Role.Switch) {
                            quick=it
                            prefs.edit().putBoolean("quick_text",it).apply()
                        }.padding(vertical=16.dp),
                        verticalAlignment=Alignment.CenterVertically,
                        horizontalArrangement=Arrangement.spacedBy(12.dp),
                    ){
                        Column(Modifier.weight(1f)){
                            Text(stringResource(R.string.quick_text))
                            Text(stringResource(R.string.quick_text_hint),
                                style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Switch(quick,null)
                    }
                    HorizontalDivider()
                    Text(stringResource(R.string.board_theme),Modifier.padding(vertical=12.dp),
                        style=MaterialTheme.typography.titleMedium)
                    listOf(R.string.system_mode, R.string.light, R.string.dark).forEachIndexed { index, res ->
                        Row(Modifier.fillMaxWidth().heightIn(min=48.dp)
                            .selectable(mode==index,role=Role.RadioButton) {theme(index)},
                            verticalAlignment=Alignment.CenterVertically,
                            horizontalArrangement=Arrangement.spacedBy(16.dp)) {
                            RadioButton(mode==index,null)
                            Text(stringResource(res))
                        }
                    }
                }
                "newLabel",
                "collab" -> {
                    val collaboration = page == "collab"
                    var viewer by remember { mutableStateOf(false) }
                    if (collaboration)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(viewer, { viewer = it })
                            Text(stringResource(R.string.viewer))
                        }
                    val label = if (collaboration) R.string.email else R.string.new_label
                    OutlinedTextField(
                        value,
                        { value = it },
                        singleLine = true,
                        label = { Text(stringResource(label)) },
                    )
                    Button(
                        enabled = value.isNotBlank(),
                        onClick = {
                            runRemote {
                                if (collaboration)
                                    account.request(
                                        "POST",
                                        "$path/collaborators",
                                        obj(
                                            "email" to value.trim(),
                                            "role" to if (viewer) "viewer" else "collaborator",
                                        ),
                                    )
                                else
                                    account.request(
                                        "POST",
                                        "/api/labels",
                                        obj("name" to value.trim()),
                                    )
                            }
                        },
                    ) {
                        Text(stringResource(R.string.save))
                    }
                    if (collaboration && n != null)
                        n.rows("collaborators").forEach { person ->
                            Text(person.optString("email"))
                            if (
                                person.optString("role") != "owner" &&
                                    n.optString("role") == "owner"
                            )
                                option(R.string.remove) {
                                    runRemote {
                                        account.request(
                                            "DELETE",
                                            "$path/collaborators/" + person.getString("userId"),
                                        )
                                    }
                                }
                        }
                }
                "labels" -> {
                    labels.forEach { label ->
                        val checked = notes.all { label.id in it.ids() }
                        Row(
                            Modifier.fillMaxWidth().clickable {
                                notes.forEach {
                                    val ids =
                                        if (checked) it.ids() - label.id else it.ids() + label.id
                                    save(it.cloneNote().put("labelIds", JSONArray(ids)))
                                }
                            },
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked, null, Modifier.padding(12.dp))
                            Text(label.getString("name"))
                        }
                    }
                    option(R.string.new_label) { menu("newLabel") }
                }
                "palette" -> {
                    val scheme=MaterialTheme.colorScheme
                    val names=stringArrayResource(R.array.color_names)
                    val backgrounds=stringArrayResource(R.array.background_names)
                    Text(stringResource(R.string.palette),style=MaterialTheme.typography.titleMedium)
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(top=12.dp)) {
                        colors.forEachIndexed { index,color ->
                            val fill = noteColor(obj("color" to color))
                            val chosen=notes.all { it.optString("color","default")==color }
                            Box(
                                Modifier.padding(4.dp).size(48.dp).clip(CircleShape)
                                    .background(fill)
                                    .border(if(chosen)3.dp else 1.dp,
                                        if(chosen)scheme.primary else scheme.outlineVariant,CircleShape)
                                    .selectable(chosen,role=Role.RadioButton){update("color",color)}
                                    .semantics {contentDescription=names[index]},
                                contentAlignment=Alignment.Center,
                            ){
                                if(chosen) Icon(Icons.Outlined.Check,null,tint=scheme.onSurface)
                                else if(index==0) Icon(Icons.Outlined.FormatColorReset,null)
                            }
                        }
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(vertical=8.dp)) {
                        art.entries.forEachIndexed { index,(name,icon) ->
                            val chosen=notes.all {it.optString("background","none")==name}
                            Box(
                                Modifier.padding(4.dp).size(48.dp).clip(CircleShape)
                                    .background(scheme.surfaceContainerHigh)
                                    .border(if(chosen)3.dp else 1.dp,if(chosen)scheme.primary else scheme.outlineVariant,CircleShape)
                                    .selectable(chosen,role=Role.RadioButton){update("background",name)},
                                contentAlignment=Alignment.Center,
                            ){Icon(icon,backgrounds[index])}
                        }
                    }
                }
                "reminder" -> {
                    val current = n?.optJSONObject("reminder")
                    var rule by
                        remember(n?.id) {
                            mutableStateOf(
                                current
                                    ?.optString("rrule")
                                    .orEmpty()
                                    .takeUnless { it == "null" }
                                    .orEmpty()
                            )
                        }
                    val rules =
                        listOf(
                            "" to R.string.once,
                            "FREQ=DAILY" to R.string.daily,
                            "FREQ=WEEKLY" to R.string.weekly,
                            "FREQ=MONTHLY" to R.string.monthly,
                            "FREQ=YEARLY" to R.string.yearly,
                        )
                    var selecting by remember { mutableStateOf(false) }
                    Box {
                        OutlinedButton({ selecting = true }) {
                            Text(
                                rules.find { it.first == rule }?.let { stringResource(it.second) }
                                    ?: rule
                            )
                        }
                        DropdownMenu(selecting, { selecting = false }) {
                            rules.forEach { (value, title) ->
                                DropdownMenuItem(
                                    text = { Text(stringResource(title)) },
                                    onClick = {
                                        rule = value
                                        selecting = false
                                    },
                                )
                            }
                        }
                    }
                    option(R.string.ed_reminder) {
                        val now =
                            current?.let {
                                java.time.Instant.parse(it.getString("remindAt"))
                                    .atZone(java.time.ZoneId.systemDefault())
                            } ?: ZonedDateTime.now().plusHours(1)
                        DatePickerDialog(
                                c,
                                { _, y, m, d ->
                                    TimePickerDialog(
                                            c,
                                            { _, h, min ->
                                                val date =
                                                    ZonedDateTime.of(
                                                        y,
                                                        m + 1,
                                                        d,
                                                        h,
                                                        min,
                                                        0,
                                                        0,
                                                        now.zone,
                                                    )
                                                if (android.os.Build.VERSION.SDK_INT >= 33)
                                                    permission.launch(
                                                        android.Manifest.permission
                                                            .POST_NOTIFICATIONS
                                                    )
                                                update(
                                                    "reminder",
                                                    obj(
                                                        "remindAt" to date.toInstant().toString(),
                                                        "timezone" to now.zone.id,
                                                        "rrule" to rule.ifBlank { null },
                                                    ),
                                                )
                                            },
                                            now.hour,
                                            now.minute,
                                            android.text.format.DateFormat.is24HourFormat(c),
                                        )
                                        .show()
                                },
                                now.year,
                                now.monthValue - 1,
                                now.dayOfMonth,
                            )
                            .show()
                    }
                    if (n != null && !n.isNull("reminder")) {
                        if (notes.size == 1)
                            option(R.string.snooze_hour) {
                                runRemote {
                                    account.request(
                                        "POST",
                                        "$path/reminder/snooze",
                                        obj(
                                            "until" to
                                                java.time.Instant.now().plusSeconds(3600).toString()
                                        ),
                                    )
                                }
                            }
                        option(R.string.remove) { update("reminder", JSONObject.NULL) }
                        val calendar =
                            Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
                                .putExtra(CalendarContract.Events.TITLE, n.optString("title"))
                                .putExtra(
                                    CalendarContract.EXTRA_EVENT_BEGIN_TIME,
                                    java.time.Instant.parse(
                                            n.getJSONObject("reminder").getString("remindAt")
                                        )
                                        .toEpochMilli(),
                                )
                        if (
                            !current?.optString("rrule").isNullOrBlank() &&
                                !current!!.isNull("rrule")
                        )
                            calendar.putExtra(
                                CalendarContract.Events.RRULE,
                                current.getString("rrule"),
                            )
                        if (calendar.resolveActivity(c.packageManager) != null)
                            option(R.string.calendar) { c.startActivity(calendar) }
                    }
                }
                "extras" -> {
                    option(R.string.summary) { menu("summarize") }
                    option(R.string.suggest_title) { menu("title") }
                    option(R.string.doc_copy) { menu("docs") }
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
                "summarize",
                "title",
                "docs" ->
                    if (n != null) {
                        var error by remember { mutableStateOf(false) }
                        LaunchedEffect(path, page) {
                            try {
                                value =
                                    withContext(Dispatchers.IO) {
                                        account.sync()
                                        if (page == "docs")
                                            JSONObject(account.request("POST", "$path/google-docs"))
                                                .getString("url")
                                        else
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
                            if (page == "docs") {
                                val uri = android.net.Uri.parse(value)
                                if (uri.scheme == "https" && uri.host == "docs.google.com") {
                                    option(R.string.ed_open) {
                                        c.startActivity(Intent(Intent.ACTION_VIEW, uri))
                                        dismiss()
                                    }
                                }
                            } else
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
                "purge" -> {
                    option(R.string.purge) { mutate("purge") }
                    option(R.string.cancel, ::dismiss)
                }
                else ->
                    if (n != null) {
                        if (!n.isNull("trashedAt")) {
                            option(R.string.restore) { mutate("restore") }
                            option(R.string.purge) { menu("purge") }
                        } else {
                            if (!n.isNull("pendingShareAt"))
                                option(R.string.accept) { mutate("accept") }
                            if(c.resources.configuration.screenWidthDp<376) {
                                val action=if (notes.all { it.optBoolean("archived") }) R.string.ed_unarchive else R.string.ed_archive
                                option(action) { mutate("archive") }
                            }
                            option(R.string.delete) { mutate("trash") }
                            option(R.string.labels) { menu("labels") }
                            option(R.string.palette) { menu("palette") }
                            option(R.string.ed_reminder) { menu("reminder") }
                            if (notes.size == 1 && !n.optBoolean("locked")) {
                                option(R.string.search_note) { menu("find") }
                                option(R.string.new_window) {
                                    c.startActivity(
                                        Intent(c, MainActivity::class.java)
                                            .setAction(Intent.ACTION_VIEW)
                                            .setData(
                                                android.net.Uri.parse("openkeep://note/" + n.id)
                                            )
                                            .addFlags(
                                                Intent.FLAG_ACTIVITY_NEW_DOCUMENT or
                                                    Intent.FLAG_ACTIVITY_MULTIPLE_TASK or
                                                    Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT
                                            )
                                    )
                                    dismiss()
                                }
                                option(R.string.markdown) {
                                    val text = buildString {
                                        if (n.optString("title").isNotEmpty())
                                            appendLine("# " + n.optString("title"))
                                        appendLine(n.plain())
                                        n.rows("items").forEach { row ->
                                            if (row.optInt("indent") == 1) append("  ")
                                            append(
                                                if (row.optBoolean("checked")) "- [x] "
                                                else "- [ ] "
                                            )
                                            appendLine(row.optString("text"))
                                        }
                                    }
                                    c.getSystemService(android.content.ClipboardManager::class.java)
                                        .setPrimaryClip(
                                            android.content.ClipData.newPlainText("OpenKeep", text)
                                        )
                                    dismiss()
                                }
                                if (n.optString("role") != "viewer")
                                    option(R.string.extras) { menu("extras") }
                                option(R.string.copy) {
                                    val copy =
                                        n.cloneNote()
                                            .put("id", java.util.UUID.randomUUID().toString())
                                    if (n.rows("attachments").isEmpty()) {
                                        copy
                                            .put("collaborators", JSONArray())
                                            .put("role", "owner")
                                            .remove("position")
                                        copy.rows("items").forEach {
                                            it.put("id", java.util.UUID.randomUUID().toString())
                                        }
                                        save(copy)
                                        dismiss()
                                    } else runRemote { account.request("POST", "$path/copy") }
                                }
                                option(R.string.collab) { menu("collab") }
                                option(R.string.history) { menu("history") }
                            }
                            option(R.string.share) {
                                val text =
                                    notes.joinToString("\n\n") { note ->
                                        (listOf(note.optString("title"), note.plain()) +
                                                note.rows("items").map { it.optString("text") })
                                            .filter { it.isNotEmpty() }
                                            .joinToString("\n")
                                    }
                                c.startActivity(
                                    Intent.createChooser(
                                        Intent(Intent.ACTION_SEND)
                                            .setType("text/plain")
                                            .putExtra(Intent.EXTRA_TEXT, text),
                                        null,
                                    )
                                )
                                dismiss()
                            }
                        }
                    }
            }
        }
    }
}
