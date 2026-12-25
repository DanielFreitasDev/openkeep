package dev.openkeep.android

import android.content.Context
import androidx.core.content.edit
import androidx.work.*
import java.io.IOException
import java.time.Instant
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import org.json.JSONArray
import org.json.JSONObject

internal val syncLock = Mutex()

/** For how long a snackbar can still take back what it announces, and a little more. */
private const val UNDO_SECONDS = 10L

/** Whether something has changed since the worker last began to send what has. */
private val asked = AtomicBoolean()

/** Has the notes synced in the background: [anew], also if a failed try has that pausing. */
fun schedule(c: Context, anew: Boolean = false) {
    asked.set(true)
    val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    val work = WorkManager.getInstance(c)
    work.enqueueUniquePeriodicWork(
        "refresh",
        ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(network).build(),
    )
    work.enqueueUniqueWork(
        "changes",
        if (anew) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
        OneTimeWorkRequestBuilder<SyncWorker>()
            .setInputData(workDataOf(CHANGES to true))
            .setInitialDelay(3, TimeUnit.SECONDS)
            .setBackoffCriteria(BackoffPolicy.LINEAR, 30, TimeUnit.SECONDS)
            .setConstraints(network)
            .build(),
    )
}

class SyncWorker(c: Context, params: WorkerParameters) : CoroutineWorker(c, params) {
    override suspend fun doWork(): Result {
        while (true) {
            asked.set(false)
            val result = sync() ?: return Result.success()
            // There is only ever one worker: what changed in the meantime has nobody else.
            if (result != Result.success() || !asked.get()) return result
        }
    }

    private suspend fun sync(): Result? {
        val account = Account.restore(applicationContext) ?: return null
        val result = attempt { account.sync() }
        val others = Account.saved(applicationContext).filter { it.key != account.key }
        // Whatever goes wrong with one account is no reason to hold back what the next one has.
        val results =
            others.map {
                attempt { if (inputData.getBoolean(CHANGES, false)) it.deliver() else it.follow() }
            }
        return if (Result.retry() in results) Result.retry() else result
    }

    private suspend fun attempt(work: suspend () -> Unit): Result =
        try {
            work()
            Result.success()
        } catch (e: ApiFailure) {
            if (e.status == 429 || e.status >= 500) Result.retry() else Result.failure()
        } catch (_: IOException) {
            Result.retry()
        }
}

/** What the work is called that only has to send what changed, not to look for news as well. */
private const val CHANGES = "changes"

private fun Account.fetch(id: String): JSONObject? =
    try {
        JSONObject(request("GET", "/api/notes/$id"))
    } catch (e: ApiFailure) {
        if (e.isGone) null else throw e
    }

/** Whether something else than an end to its reminder has happened to this note since [base]. */
private fun JSONObject.goesOnFrom(base: JSONObject): Boolean {
    val reminder = reminder()
    return delta(base, "type", "title", "bodyHtml", *stateFields).length() > 0 ||
        rows("items").toString() != base.rows("items").toString() ||
        ids() != base.ids() ||
        roles() != base.roles() ||
        reminder != null && base.reminder()?.became(reminder) != true
}

/** What those who share this note may do to it, by address. */
private fun JSONObject.roles() = sharees().mapValues { it.value.optString("role") }

/** What of a note is one person's own, and goes its own way to the server. */
private val stateFields =
    arrayOf("color", "pinned", "archived", "background", "position", "isTemplate", "pendingShareAt")

/** Keeps [n], which is what somebody has made of the note that they have [seen]. */
internal fun Account.save(n: JSONObject, seen: JSONObject) = db.save(n) { known(it, seen) }

/**
 * What somebody who has [seen] the note this way knows of the one that is [there]. What changed on
 * the server since is left out: the next that they do to it is not done to that, and would seem to
 * take it back.
 */
private fun Account.known(there: JSONObject, seen: JSONObject): JSONObject {
    val known = there.cloneNote()
    for (field in arrayOf("type", "title", *stateFields)) if (seen.has(field))
        known.put(field, seen.get(field))
    for (field in listOf("trashedAt", "reminder")) known.put(
        field,
        seen.opt(field) ?: JSONObject.NULL,
    )
    for (field in listOf("labelIds", "collaborators")) known.put(field, seen.opt(field))
    // The server may write the same text another way, which is no reason to have the two merged.
    val body = seen.optString("bodyHtml")
    if (encodeBody(decodeBody(body)) != encodeBody(decodeBody(there.optString("bodyHtml"))))
        known.put("bodyHtml", body)
    val items = seen.rows("items").map { it.cloneNote().put("id", itemId(it.id)) }
    return known.put("items", JSONArray(items))
}

/** This list as the text that hiding its checkboxes makes of it. */
private fun JSONObject.asTextNote() =
    cloneNote().put("type", "text").put("bodyHtml", asText()).put("items", JSONArray())

/**
 * Sends [change] on top of what has become of the note elsewhere. Nobody is asked anything: as in
 * the reference, what does not get in each other's way both counts, and else the last to arrive
 * does, which is this one.
 */
private fun Account.push(change: Change) {
    val n = change.local
    val path = "/api/notes/${n.id}"
    val remote = fetch(n.id)
    val mine = n.optString("role") == "owner"
    var base = change.base
    // Deleted for good elsewhere is the last word on a note. So is it on somebody else's if they
    // share it no more or have put it in their trash.
    val gone =
        if (remote == null) base != null && !base.optBoolean("_creating")
        else !mine && !remote.isNull("trashedAt")
    if (gone) {
        db.ack(change, null)
        return
    }
    // Someone else's note has no trash here: deleting it ends the sharing with this person. That
    // cannot be taken back, so it waits for as long as the snackbar offers to undo it.
    val leaving = !mine && !n.isNull("trashedAt")
    if (
        leaving &&
            Instant.parse(n.getString("trashedAt")) > Instant.now().minusSeconds(UNDO_SECONDS)
    )
        return
    if (n.optBoolean("purge") && !leaving) {
        if (remote != null) {
            if (remote.isNull("trashedAt")) {
                // Either somebody has taken it out of the trash since, or the server has yet to
                // hear that it went there. An empty note the editor left behind never did, and if
                // another device has written in it meanwhile it is not empty any more.
                val stays =
                    if (n.optBoolean("discard")) !remote.isBlankNote()
                    else base?.isNull("trashedAt") == false
                if (stays) {
                    db.ack(change, remote) { known(it, n) }
                    return
                }
                request("POST", "$path/trash")
            }
            request("DELETE", path)
        }
        db.ack(change, null)
        return
    }
    if (remote == null) {
        val create =
            (base ?: n).delta(
                JSONObject(),
                "id",
                "type",
                "title",
                "bodyHtml",
                "pinned",
                "color",
                "background",
            )
        if (base == null) db.startCreate(n, create)
        request("POST", "/api/notes", create)
        base = create.cloneNote().put("archived", false)
    }
    base = (base ?: remote ?: throw ApiFailure(409)).arrived(remote)
    try {
        send(base, n, remote)
    } catch (e: ApiFailure) {
        // Somebody can leave a note even if it takes nothing from them any more.
        if (!leaving || e.isPassing) throw e
    }
    if (leaving) request("DELETE", "$path/collaborators/$user")
    else if (n.isTrashedSince(base)) request("POST", "$path/trash")
    db.ack(change, if (leaving) null else fetch(n.id) ?: throw ApiFailure(409)) { known(it, n) }
}

private fun JSONObject.isTrashedSince(base: JSONObject) =
    !isNull("trashedAt") && base.isNull("trashedAt")

/** Sends all that is different in [to] and was not in [from], on top of what [remote] is by now. */
private fun Account.send(from: JSONObject, to: JSONObject, remote: JSONObject?) {
    var base = from
    var n = to
    val path = "/api/notes/${n.id}"
    // Whoever goes on with a note takes it out of the trash that somebody else put it in.
    val restored = !base.isNull("trashedAt") && n.isNull("trashedAt")
    val comesBack = remote?.isNull("trashedAt") == false && (restored || n.goesOnFrom(base))
    if (comesBack) request("POST", "$path/restore")
    if (base.isList != n.isList) {
        val before = remote ?: fetch(n.id) ?: throw ApiFailure(409)
        var made: String? = null
        if (before.isList != n.isList) {
            val way = obj("to" to n.getString("type"), "keepText" to true)
            val converted = JSONObject(request("POST", "$path/convert", way))
            if (
                before.optString("bodyHtml") == base.optString("bodyHtml") &&
                    before.rows("items").toString() == base.rows("items").toString()
            )
                made = converted.optString("bodyHtml")
        }
        // The text from here takes the place of the one that the server made of the same list. If
        // the list was another one by then, or text already, the server merges the two.
        if (!n.isList) base = base.cloneNote().put("bodyHtml", made ?: base.asText())
        else if (before.isList) base = base.cloneNote().put("items", twins(n, before))
    } else if (n.isList && remote?.isList == false) {
        // It is text by now, which is where to add what changed in the list.
        base = base.asTextNote()
        n = n.asTextNote()
    }
    val patch = contentPatch(base, n)
    if (patch.length() > 0) {
        db.sending(n.id, patch.delta(JSONObject(), "title", "bodyHtml"))
        request("PATCH", path, patch)
    }
    val state = n.delta(base, *stateFields)
    // Two devices could have given their new notes the same place. The server does not.
    if (n.optString("position") == n.optString(MADE_AT)) state.remove("position")
    // At any of these it puts the note at the top, unless it hears where that is to be.
    val rises = comesBack || state.has("pinned") || state.has("archived")
    if (rises && remote != null && !state.has("position"))
        state.put("position", remote.getString("position"))
    if (state.length() > 0) request("PATCH", "$path/state", state)
    if (n.isList && n.rows("items").toString() != base.rows("items").toString())
        syncItems(path, base, n, fetch(n.id) ?: throw ApiFailure(409))
    for (id in base.ids() - n.ids()) request("DELETE", "$path/labels/$id")
    for (id in n.ids() - base.ids()) request("PUT", "$path/labels/$id")
    if (base.reminder().toString() != n.reminder().toString())
        syncReminder(path, base.reminder(), n.reminder())
    syncPeople(path, base, n, remote)
    // In the trash, or without the person who leaves it, the note takes nothing more from here.
    if (n.isTrashedSince(base))
        for (added in db.uploads()) if (added.getString("note") == n.id) transfer(added)
}

/**
 * This base with what was sent last in it, as far as the server [remote] has it. When its answer
 * got lost that still counts as sent, or it would pass for somebody else's doing.
 */
private fun JSONObject.arrived(remote: JSONObject?): JSONObject {
    val sent = optJSONObject(SENT) ?: return this
    val base = cloneNote()
    for (field in listOf("title", "bodyHtml")) if (
        sent.has(field) && sent.opt(field) == remote?.opt(field)
    )
        base.put(field, sent.get(field))
    val items = remote?.rows("items").orEmpty().associateBy { it.id }
    for (item in base.rows("items")) {
        val there = items[item.id]?.takeIf { it.words() == sent.optString(item.id) } ?: continue
        item.put("text", there.opt("text")).put("html", there.opt("html"))
    }
    val people = remote?.sharees().orEmpty() - base.sharees().keys
    val invited = people.filterKeys(sent::has).values
    return base.put("collaborators", JSONArray(base.rows("collaborators") + invited))
}

/**
 * The items of the list [there] that lines of [next] are the same as, both lists being made of one
 * text. From now on they are the same items.
 */
private fun Account.twins(next: JSONObject, there: JSONObject): JSONArray {
    val items = next.rows("items")
    val known = items.map { itemId(it.id) }.toSet()
    val left = there.rows("items").toMutableList()
    val found = JSONArray()
    for (item in items) {
        val twin =
            left.find { it.id == itemId(item.id) }
                ?: left.find { it.id !in known && it.words() == item.words() }
                ?: continue
        left.remove(twin)
        // What happened to it there since is news.
        found.put(twin.cloneNote().put("checked", false).put("indent", 0))
        learn(item.id, twin.id)
    }
    return found
}

private fun Account.syncReminder(path: String, base: JSONObject?, next: JSONObject?) {
    if (next == null) {
        request("DELETE", "$path/reminder")
        return
    }
    val same = base?.became(next) == true
    val done = next.instant("completedAt")?.takeIf { it != base?.instant("completedAt") }
    val snoozed = next.instant("snoozedUntil")?.takeIf { it != base?.instant("snoozedUntil") }
    // The server has one that is saved go off again, even at the time that it did.
    if (!same || done == null && snoozed == null) request("PUT", "$path/reminder", next)
    if (done != null) complete(path, done)
    if (snoozed != null) request("POST", "$path/reminder/snooze", obj("until" to "$snoozed"))
}

/**
 * Sends who came to the note here, who left it, and who may do something else to it than before.
 * Nobody is asked about somebody whom the server will not have on it: they stay off, and the note
 * remembers why.
 */
private fun Account.syncPeople(
    path: String,
    base: JSONObject,
    next: JSONObject,
    remote: JSONObject?,
) {
    val before = base.sharees()
    val after = next.sharees()
    val there = remote?.sharees().orEmpty()
    for (email in before.keys - after.keys) {
        val person = there[email] ?: continue
        try {
            request("DELETE", "$path/collaborators/${person.getString("userId")}")
        } catch (e: ApiFailure) {
            // Some people only the owner may take off, who may have been faster at it, too.
            if (e.status != 403 && !e.isGone) throw e
        }
    }
    for ((email, person) in after) {
        val role = person.getString("role")
        val old = before[email]
        val now = there[email]
        if (old == null && now != null || old?.optString("role") == role) continue
        try {
            if (now != null) {
                val user = now.getString("userId")
                request("PATCH", "$path/collaborators/$user", obj("role" to role))
            } else {
                db.sending(next.id, obj(email to true))
                request("POST", "$path/collaborators", obj("email" to email, "role" to role))
            }
        } catch (e: ApiFailure) {
            if (!e.isRefusal) throw e
            if (now == null && e.code != "already_collaborator") db.refuse(next.id, email, e.code)
        }
    }
}

/** Tells the server that what the reminder went off for was [done] by then. */
private fun Account.complete(path: String, done: Instant) {
    val rang = JSONObject(request("GET", path)).reminder()?.instant("rangAt")
    // It has gone off once more since, which this says nothing about.
    if (rang != null && rang > done) return
    try {
        request("POST", "$path/reminder/complete")
    } catch (e: ApiFailure) {
        // An older server at least stops telling about it.
        if (e.status != 404) throw e
        request("POST", "$path/reminder/dismiss")
    }
}

/**
 * The id the server has for the list item [id]. Whenever a list was text in the meantime, its items
 * come back with new ones, so that one may lead to the next.
 */
internal fun Account.itemId(id: String): String =
    memory.getString(id, null)?.takeIf { it != id }?.let { itemId(it) } ?: id

/** From now on [itemId] leads from [id] to [real]. */
private fun Account.learn(id: String, real: String) {
    if (itemId(id) != real) check(memory.edit().putString(itemId(id), real).commit())
}

/** What the item says, always written the same way whoever wrote it. */
private fun JSONObject.words() = encodeBody(decodeBody(entryHtml()))

private fun JSONObject.says(other: JSONObject) =
    entryHtml() == other.entryHtml() || words() == other.words()

private fun JSONObject.isLike(other: JSONObject) =
    says(other) &&
        listOf("checked", "indent").all { opt(it).toString() == other.opt(it).toString() }

/** Takes what the server has to be told of the words of [item], which was [original] before. */
private fun JSONObject.takeWords(item: JSONObject, original: JSONObject?, there: JSONObject?) {
    if (there != null && item.says(original ?: there)) return
    val ours = item.words()
    val both =
        if (there == null || original == null) ours
        else merge(original.words(), there.words(), ours)
    if (there != null && both == there.words()) return
    val text = decodeBody(both).toString()
    // Too long for one item: then the last to arrive has it, and the history has the other.
    if (both == ours || text.length > ITEM_MAX) {
        put("text", item.optString("text"))
        if (item.optString("html").isNotEmpty()) put("html", item.optString("html"))
    } else put("text", text).put("html", both)
}

/** The position of the item that is number [index] in a list. */
private fun placed(index: Int) = "a0" + index.toString().padStart(6, '0') + "V"

private fun String.bare() = replace("-", "")

/** Sends what differs between the lists [base] and [next], to go on top of the one [remote] has. */
private fun Account.syncItems(
    path: String,
    base: JSONObject,
    next: JSONObject,
    remote: JSONObject,
) {
    if (remote.optBoolean("locked") || remote.optString("role") == "viewer") throw ApiFailure(409)
    val before = base.rows("items").associateBy { it.id }
    val current = remote.rows("items").associateByTo(mutableMapOf()) { it.id }
    // The answer to an item that was sent may have got lost. Its position has the id from here.
    for (id in next.rows("items").map { itemId(it.id) }) if (id !in current)
        current.values
            .find { it.optString("position").endsWith("V${id.bare()}V") }
            ?.let { learn(id, it.id) }
    // What was taken off the list elsewhere stays away, unless somebody went on with it here.
    val items =
        next.rows("items").filter {
            val id = itemId(it.id)
            id in current || before[id]?.isLike(it) != true
        }
    val ids = items.map { itemId(it.id) }
    val reordered = ids != before.keys.filter(ids.toSet()::contains)
    for (id in before.keys - ids.toSet()) if (current.remove(id) != null)
        request("DELETE", "$path/items/$id")
    val checked = current.mapValues { (_, item) -> item.optBoolean("checked") }.toMutableMap()
    val wanted = mutableMapOf<String, Boolean>()
    items.forEachIndexed { i, item ->
        val id = itemId(item.id)
        val there = current[id]
        val original = before[id]
        val on = item.optBoolean("checked")
        val data = item.delta((if (there == null) null else original) ?: JSONObject(), "indent")
        data.takeWords(item, original, there)
        if (there != null) {
            if (reordered) data.put("position", placed(i))
            if (data.length() > 0) {
                if (data.has("text")) db.sending(next.id, obj(id to data.words()))
                request("PATCH", "$path/items/$id", data)
            }
            val changed = on != (original?.optBoolean("checked") ?: false)
            wanted[id] = if (changed) on else checked.getValue(id)
        } else {
            data.put("position", placed(i) + "${id.bare()}V").put("checked", on)
            val added = JSONObject(request("POST", "$path/items", data))
            learn(id, added.id)
            checked[added.id] = added.optBoolean("checked")
            wanted[added.id] = on
        }
    }
    // From the top down: an item takes the ones under it along, some of which may have to go back.
    for ((id, on) in wanted) {
        if (checked[id] == on) continue
        val done = JSONObject(request("PATCH", "$path/items/$id", obj("checked" to on)))
        checked[id] = on
        for (item in done.rows("cascaded")) checked[item.id] = item.optBoolean("checked")
    }
}

/** Does to the attachments on the server what [change] did to them here. */
private fun Account.transfer(change: JSONObject) {
    val id = change.id
    val kind = change.getString("kind")
    val note = change.getString("note")
    val target = change.optString("replace")
    try {
        if (kind == REMOVED) {
            request("DELETE", "/api/attachments/$target")
            db.uploaded(change)
            return
        }
        val subject = target.ifEmpty { id }
        val removed =
            db.uploads().any {
                it.getString("kind") == REMOVED && it.optString("replace") == subject
            }
        if (removed || !file(id).exists()) {
            db.dropUpload(id)
            return
        }
        val stored =
            if (kind == "drawings") sendDrawing(change, note, target)
            else JSONObject(upload("POST", "/api/notes/$note/$kind?id=$id", change))
        keep(change, stored)
    } catch (e: ApiFailure) {
        // Without its note, or the drawing it changes, there is nothing left to do for it.
        if (!e.isGone || db.isUnsent(note)) throw e
        db.dropUpload(id)
    }
}

private fun Account.upload(
    method: String,
    path: String,
    change: JSONObject,
    strokes: String? = null,
) =
    send(
        method,
        path,
        MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .apply { if (strokes != null) addFormDataPart("drawing", outward(strokes)) }
            .addFormDataPart(
                "file",
                change.getString("name"),
                file(change.id).asRequestBody(change.getString("mime").toMediaType()),
            )
            .build(),
    ) {
        it.string()
    }

/** Older servers cannot tell a drawing that comes twice, so this looks for it there first. */
private fun Account.sendDrawing(change: JSONObject, note: String, target: String): JSONObject {
    val strokes = strokes(change).toString()
    if (target.isNotEmpty())
        return JSONObject(upload("PUT", "/api/attachments/$target/drawing", change, strokes))
    val sending = Account.sendingKey(change.id)
    val there = fetch(note)?.rows("attachments") ?: throw ApiFailure(404, "not_found")
    val before = memory.getStringSet(sending, null)
    if (before == null)
        check(memory.edit().putStringSet(sending, there.map { it.id }.toSet()).commit())
    val arrived =
        there
            .filter { before != null && it.optString("kind") == "drawing" && it.id !in before }
            .find {
                it.id == change.id ||
                    DrawingPage.decode(
                            JSONObject(request("GET", "/api/attachments/${it.id}/drawing"))
                        )
                        .isLike(DrawingPage.decode(JSONObject(strokes)))
            }
    val stored =
        arrived
            ?: JSONObject(
                upload("POST", "/api/notes/$note/drawings?id=${change.id}", change, strokes)
            )
    memory.edit { remove(sending) }
    return stored
}

/** Sends what was done to the labels here. It goes before the notes, which may carry new ones. */
private fun Account.pushLabels() {
    for (change in db.labelChanges()) try {
        when (change.kind) {
            LabelChange.CREATE -> {
                val made = request("POST", "/api/labels", obj("name" to change.name))
                db.labelSent(change, JSONObject(made).id)
            }
            LabelChange.RENAME -> {
                request("PATCH", "/api/labels/${change.id}", obj("name" to change.name))
                db.labelSent(change)
            }
            LabelChange.DELETE -> {
                request("DELETE", "/api/labels/${change.id}")
                db.labelSent(change)
            }
        }
    } catch (e: ApiFailure) {
        if (e.isPassing) throw e
        // The server's word is final, but a label of the same name made elsewhere serves as well.
        val twin =
            if (change.kind == LabelChange.CREATE && e.status == 409)
                JSONArray(request("GET", "/api/labels")).entriesList().find {
                    it.isNull("parentId") && it.name.equals(change.name, ignoreCase = true)
                }
            else null
        if (twin != null) db.labelSent(change, twin.id) else db.labelRefused(change)
    }
}

/** Tells the server that the reminder of [note] was seen, for it to leave it at that. */
private fun Account.dismiss(note: String) {
    try {
        request("POST", "/api/notes/$note/reminder/dismiss")
    } catch (e: ApiFailure) {
        // Without the reminder there is nothing left to dismiss.
        if (e.isPassing) throw e
    }
}

/** Whether the account's notes have ever reached this device. */
internal val Account.received
    get() = memory.getBoolean("received", false)

/** Sends all that changed here. Answers what is wrong with a change that the server refused. */
private fun Account.sendChanges(): ApiFailure? {
    var failure: ApiFailure? = null
    pushLabels()
    Alarms.dismissed(this, ::dismiss)
    for (entry in db.pending()) try {
        push(entry)
    } catch (e: ApiFailure) {
        if (e.status == 401 || e.status >= 500) throw e
        failure = e
    }
    for (change in db.uploads()) try {
        // Until its note comes back from the trash, it waits.
        if (!db.isTrashed(change.getString("note"))) hand(change.id, ::transfer)
    } catch (e: ApiFailure) {
        failure = e
    }
    return failure
}

/** Sends what changed in this account while another one is in use. */
internal suspend fun Account.deliver() = behind { sendChanges() }

/** Keeps the notes and the reminders of this account up to date while another one is in use. */
private suspend fun Account.follow() = behind { exchange().failure }

/** Has [work] done for this account unless it is in use by now, which has it synced anyway. */
private suspend fun Account.behind(work: () -> ApiFailure?) =
    withContext(Dispatchers.IO) {
        syncLock.withLock {
            if (isSignedIn && Account.active(context) != key) work()?.let { throw it }
        }
    }

/** What the server has now, and what was wrong with a change that it refused. */
private class News(val attachments: List<JSONObject>, val failure: ApiFailure?)

/** Sends what changed here and takes in the notes, the labels and the settings of the server. */
private fun Account.exchange(): News {
    // What is due here goes off before the server's word that it went off elsewhere arrives.
    Alarms.check(context)
    val failure = sendChanges()
    val notes =
        listOf("active", "archived", "trash", "templates")
            .flatMap { JSONArray(request("GET", "/api/notes?view=$it")).entriesList() }
            .distinctBy { it.id }
    val labels = JSONArray(request("GET", "/api/labels")).entriesList()
    db.refresh(notes, labels)
    learnName(notes)
    memory.edit { putBoolean("received", true) }
    Alarms.check(context)
    Widgets.refreshSoon(context)
    // A server that refuses these is no reason to hold the notes back.
    try {
        pushSettings()
        pullSettings()
    } catch (_: ApiFailure) {}
    return News(notes.flatMap { it.rows("attachments") }, failure)
}

/**
 * Sends what changed here and takes in what the server has. [arrived] runs once the notes are on
 * the device, and again now and then while their attachments follow.
 */
suspend fun Account.sync(arrived: suspend () -> Unit = {}) =
    withContext(Dispatchers.IO) {
        syncLock.withLock {
            if (Account.active(context) != key) return@withLock
            val news = exchange()
            arrived()
            var told = System.nanoTime()
            val missing = news.attachments.filterNot(::isCached)
            for (entry in missing) {
                val file = file(entry.id)
                val temp = java.io.File(file.path + ".part")
                send("GET", "/api/attachments/${entry.id}/file", null) { body ->
                    temp.outputStream().use { body.byteStream().copyTo(it) }
                }
                if (entry.optString("kind") == "drawing") fetchStrokes(entry.id)
                if (!temp.renameTo(file)) throw IOException()
                cached(entry)
                if (System.nanoTime() - told > TimeUnit.SECONDS.toNanos(1)) {
                    arrived()
                    told = System.nanoTime()
                }
            }
            if (missing.isNotEmpty()) Widgets.refreshSoon(context)
            sweep((news.attachments + db.uploads()).mapTo(HashSet()) { it.id })
            news.failure?.let { throw it }
        }
    }
