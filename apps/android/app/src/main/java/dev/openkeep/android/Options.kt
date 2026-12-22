package dev.openkeep.android

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.provider.CalendarContract
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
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
import androidx.compose.ui.res.pluralStringResource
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
    // Sheets as the reference draws them: 28 dp top corners, no handle, the note's own color
    // for note actions, 48.76 dp rows with the icon at 24 dp and 16 sp text at 72 dp.
    val kind = page.substringBefore("/")
    val listPage = kind in setOf("", "more", "noteMore", "noteExtras", "extras", "purge", "emptyTrash")
    val noteScoped = notes.size == 1 && kind in setOf("noteMore", "noteExtras", "palette", "labels", "extras", "find")
    if (kind == "collab" && n != null) {
        CollaboratorEditor(account, n) { runRemote {} }
        return
    }
    if (kind == "labels") {
        NoteLabelPicker(account, labels, notes, save) { menu("") }
        return
    }
    if (kind == "editLabels") {
        LabelEditor(account, labels) { runRemote {} }
        return
    }
    if (kind == "settings") {
        LaunchedEffect(Unit) {
            c.startActivity(Intent(c, SettingsActivity::class.java))
            dismiss()
        }
        return
    }
    if (kind == "confirmTrash") {
        // Keep confirms before moving notes to the trash and says when they will be purged.
        val days = Account.prefs(c).getInt("trash_retention_days", 7)
        AlertDialog(
            onDismissRequest = ::dismiss,
            title = { Text(pluralStringResource(R.plurals.delete_note_title, notes.size)) },
            text = { Text(pluralStringResource(R.plurals.trash_note_warning, notes.size, days)) },
            confirmButton = { TextButton({ dismiss(); mutate("trash") }) { Text(stringResource(R.string.delete)) } },
            dismissButton = { TextButton(::dismiss) { Text(stringResource(R.string.cancel)) } },
        )
        return
    }
    if (kind == "emptyTrash") {
        // Keep asks in a dialog: "Empty Trash?" with Cancel and Empty Trash.
        AlertDialog(
            onDismissRequest = ::dismiss,
            title = { Text(stringResource(R.string.empty_trash_title)) },
            text = { Text(stringResource(R.string.empty_trash_message)) },
            confirmButton = {
                TextButton({ runRemote { account.request("POST", "/api/notes/trash/empty") } }) {
                    Text(stringResource(R.string.empty_trash))
                }
            },
            dismissButton = { TextButton(::dismiss) { Text(stringResource(R.string.cancel)) } },
        )
        return
    }
    ModalBottomSheet(
        onDismissRequest = ::dismiss,
        dragHandle = null,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
        containerColor = sheetColor(if (noteScoped) n else null),
    ) {
        Column(
            Modifier.fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = if (listPage) 0.dp else 24.dp)
                .padding(top = 8.dp, bottom = 8.dp)
        ) {
            @Composable
            fun option(id: Int, action: () -> Unit) {
                val icon = when (id) {
                    R.string.delete -> KeepIcons.delete
                    R.string.ed_archive -> KeepIcons.archive
                    R.string.ed_unarchive -> KeepIcons.unarchive
                    R.string.labels -> KeepIcons.label
                    R.string.palette -> KeepIcons.palette
                    R.string.ed_reminder, R.string.ed_reminder_menu -> KeepIcons.addAlert
                    R.string.rem_pick -> KeepIcons.schedule
                    R.string.search_note -> KeepIcons.search
                    R.string.new_window -> Icons.AutoMirrored.Outlined.OpenInNew
                    R.string.copy -> KeepIcons.contentCopy
                    R.string.markdown -> Icons.Outlined.ContentPaste
                    R.string.collab, R.string.ed_collaborator -> KeepIcons.personAdd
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
                    Modifier.fillMaxWidth().clickable(role=Role.Button,onClick=action)
                        .heightIn(min=48.76.dp).padding(horizontal = if (listPage) 24.dp else 0.dp),
                    verticalAlignment=Alignment.CenterVertically,
                    horizontalArrangement=Arrangement.spacedBy(24.dp),
                ) {
                    if(icon!=null) Icon(icon,null,tint=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(stringResource(id),style=keepStyle(16f),color=MaterialTheme.colorScheme.onSurface)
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
                    // Measured on the reference: 24 dp side inset, "Color" and "Background"
                    // headings, 48 dp swatches 14.5 dp apart, 64 dp thumbnails 12 dp apart, a 2 dp
                    // primary ring and a 16 dp check badge on the chosen one.
                    val scheme=MaterialTheme.colorScheme
                    val names=stringArrayResource(R.array.color_names)
                    val backgrounds=stringArrayResource(R.array.background_names)
                    val dark=scheme.surface.luminance()<.5f
                    @Composable
                    fun swatch(size: androidx.compose.ui.unit.Dp, chosen: Boolean, description: String,
                        pick: () -> Unit, content: @Composable BoxScope.() -> Unit) {
                        Box(Modifier.size(size).selectable(chosen,role=Role.RadioButton,onClick=pick)
                            .semantics { contentDescription=description }) {
                            Box(Modifier.matchParentSize().clip(CircleShape)
                                .border(if(chosen) 2.dp else 1.dp,
                                    if(chosen) scheme.primary else scheme.outline,CircleShape),
                                contentAlignment=Alignment.Center, content=content)
                            if(chosen) Box(Modifier.align(Alignment.TopEnd).size(16.dp)
                                .background(scheme.primary,CircleShape),contentAlignment=Alignment.Center) {
                                Icon(KeepIcons.check,null,Modifier.size(12.dp),tint=scheme.onPrimary)
                            }
                        }
                    }
                    Text(stringResource(R.string.ed_color_heading),style=keepStyle(16f),color=scheme.onSurface)
                    Row(Modifier.horizontalScroll(rememberScrollState()).padding(top=12.dp,bottom=24.dp),
                        horizontalArrangement=Arrangement.spacedBy(14.5.dp)) {
                        colors.forEachIndexed { index,color ->
                            val chosen=notes.all { it.optString("color","default")==color }
                            swatch(48.dp,chosen,stringResource(if(chosen) R.string.ed_color_swatch_selected else R.string.ed_color_swatch,names[index]),{update("color",color)}) {
                                Box(Modifier.matchParentSize().background(
                                    if(index==0) scheme.surface else noteColor(obj("color" to color))))
                                if(index==0) Icon(KeepIcons.formatColorReset,null,tint=scheme.onSurfaceVariant)
                            }
                        }
                    }
                    Text(stringResource(R.string.ed_background_heading),style=keepStyle(16f),color=scheme.onSurface)
                    Row(Modifier.horizontalScroll(rememberScrollState())
                        .padding(start=6.dp,top=10.dp,bottom=26.dp),
                        horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                        art.forEachIndexed { index,name ->
                            val chosen=notes.all {it.optString("background","none")==name}
                            swatch(64.dp,chosen,stringResource(R.string.ed_theme_swatch,backgrounds[index]),{update("background",name)}) {
                                val tint=artThumb[name]
                                Box(Modifier.matchParentSize().background(
                                    if(tint==null) scheme.surface else Color(if(dark) tint.second else tint.first)))
                                val drawing=BackgroundArt[name]
                                if(drawing==null) Icon(KeepIcons.imageNotSupported,null,Modifier.size(28.dp),tint=scheme.onSurfaceVariant)
                                else Icon(drawing,null,Modifier.size(28.dp),
                                    tint=if(dark) Color(0xb3e8eaed) else Color(0x9e202124))
                            }
                        }
                    }
                }
                "reminder" -> {
                    // Keep's sheet: "Remind me later", then Later today (or Tomorrow evening),
                    // Tomorrow morning and next week's weekday, each with its time, then "Pick a
                    // date & time". OpenKeep's repeat and calendar extras follow.
                    val zone = java.time.ZoneId.systemDefault()
                    val nowLocal = ZonedDateTime.now(zone)
                    val evening = nowLocal.toLocalDate().atTime(18, 0).atZone(zone)
                    val quick = buildList {
                        if (nowLocal.isBefore(evening)) add(R.string.rem_later_today to evening)
                        else add(R.string.rem_tomorrow_evening to evening.plusDays(1))
                        add(R.string.rem_tomorrow_morning to nowLocal.toLocalDate().plusDays(1).atTime(8, 0).atZone(zone))
                        add(0 to nowLocal.toLocalDate().plusWeeks(1).atTime(8, 0).atZone(zone))
                    }
                    val clock = java.time.format.DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT)
                    Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(KeepIcons.notifications, null, tint = MaterialTheme.colorScheme.primary)
                        Text(stringResource(R.string.rem_title), style = keepStyle(18f, 500), color = MaterialTheme.colorScheme.onSurface)
                    }
                    Text(stringResource(R.string.rem_subtitle), Modifier.padding(top = 4.dp, bottom = 16.dp),
                        style = keepStyle(16f), color = MaterialTheme.colorScheme.onSurface)
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    quick.forEach { (label, at) ->
                        Row(
                            Modifier.fillMaxWidth().clickable(role = Role.Button) {
                                if (android.os.Build.VERSION.SDK_INT >= 33)
                                    permission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
                                update("reminder", obj("remindAt" to at.toInstant().toString(), "timezone" to zone.id, "rrule" to null))
                            }.height(48.76.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(24.dp),
                        ) {
                            Icon(KeepIcons.schedule, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(
                                if (label == 0) stringResource(R.string.rem_next_day,
                                    at.dayOfWeek.getDisplayName(java.time.format.TextStyle.FULL, androidx.compose.ui.platform.LocalConfiguration.current.locales[0])
                                        .replaceFirstChar { it.titlecase() })
                                else stringResource(label),
                                Modifier.weight(1f), style = keepStyle(16f), color = MaterialTheme.colorScheme.onSurface)
                            Text(clock.format(at), style = keepStyle(16f), color = MaterialTheme.colorScheme.onSurface)
                        }
                    }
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
                    option(R.string.rem_pick) {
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
                "noteMore" ->
                    if (n != null) {
                        Text(
                            editedLabel(n),
                            Modifier.fillMaxWidth().height(49.14.dp).padding(horizontal = 24.dp)
                                .wrapContentHeight(Alignment.CenterVertically),
                            style = keepStyle(16f, 500),
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        if (!n.isNull("trashedAt")) {
                            option(R.string.restore) { mutate("restore") }
                            option(R.string.purge) { menu("purge") }
                        } else {
                            // Keep's current order: Reminder, Find in note, Make a copy, Send,
                            // Labels, Delete, Help & feedback (Collaborator is in the header).
                            val collaboratorInHeader = NoteSettings.get(c, "sharingEnabled") && !n.optBoolean("locked")
                            if (collaboratorInHeader) option(R.string.ed_reminder_menu) { menu("reminder") }
                            if (!n.optBoolean("locked")) option(R.string.search_note) { menu("find") }
                            option(R.string.copy) { copyNote(n, account, path, save, runRemote, ::dismiss) }
                            option(R.string.share) { sendNotes(c, notes); dismiss() }
                            option(R.string.labels) { menu("labels") }
                            option(R.string.delete) { menu("confirmTrash") }
                            option(R.string.help_feedback) {
                                runCatching {
                                    c.startActivity(Intent(Intent.ACTION_VIEW,
                                        android.net.Uri.parse(resources.getString(R.string.help_url))))
                                }
                                dismiss()
                            }
                            if (!n.optBoolean("locked")) option(R.string.extras) { menu("noteExtras") }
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
                        option(R.string.markdown) { copyMarkdown(c, n); dismiss() }
                        option(R.string.history) { menu("history") }
                        if (n.optString("role") != "viewer") {
                            option(R.string.summary) { menu("summarize") }
                            option(R.string.suggest_title) { menu("title") }
                            option(R.string.doc_copy) { menu("docs") }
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
                            val archiveAction=if (notes.all { it.optBoolean("archived") }) R.string.ed_unarchive else R.string.ed_archive
                            option(archiveAction) { mutate("archive") }
                            option(R.string.delete) { menu("confirmTrash") }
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
                                option(R.string.markdown) { copyMarkdown(c, n); dismiss() }
                                if (n.optString("role") != "viewer")
                                    option(R.string.extras) { menu("extras") }
                                option(R.string.copy) { copyNote(n, account, path, save, runRemote, ::dismiss) }
                                option(R.string.collab) { menu("collab") }
                                option(R.string.history) { menu("history") }
                            }
                            option(R.string.share) { sendNotes(c, notes); dismiss() }
                        }
                    }
            }
        }
    }
}


/** "Edited …" as the reference phrases it: just now, today's time, yesterday or a date. */
@Composable
internal fun editedLabel(note: JSONObject): String {
    val stamp = runCatching { java.time.Instant.parse(note.optString("updatedAt")) }.getOrNull()
        ?: return stringResource(R.string.ed_edited_now)
    val zone = java.time.ZoneId.systemDefault()
    val now = java.time.ZonedDateTime.now(zone)
    val at = stamp.atZone(zone)
    val time = java.time.format.DateTimeFormatter.ofLocalizedTime(java.time.format.FormatStyle.SHORT).format(at)
    return when {
        java.time.Duration.between(stamp, now.toInstant()).seconds < 60 -> stringResource(R.string.ed_edited_now)
        at.toLocalDate() == now.toLocalDate() -> stringResource(R.string.ed_edited_today, time)
        at.toLocalDate() == now.toLocalDate().minusDays(1) -> stringResource(R.string.ed_edited_yesterday, time)
        else -> stringResource(R.string.ed_edited_before,
            java.time.format.DateTimeFormatter.ofPattern(
                if (at.year == now.year) "MMM d" else "MMM d, yyyy").format(at))
    }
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

private fun sendNotes(c: android.content.Context, notes: List<JSONObject>) {
    val text =
        notes.joinToString("\n\n") { note ->
            (listOf(note.optString("title"), note.plain()) + note.rows("items").map { it.optString("text") })
                .filter { it.isNotEmpty() }
                .joinToString("\n")
        }
    c.startActivity(
        Intent.createChooser(
            Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text),
            null,
        )
    )
}
