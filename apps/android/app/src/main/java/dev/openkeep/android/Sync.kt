package dev.openkeep.android

import android.content.Context
import androidx.work.*
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import org.json.JSONArray
import org.json.JSONObject

internal val syncLock = Mutex()

fun schedule(c: Context) {
    val network = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    val work = WorkManager.getInstance(c)
    work.enqueueUniquePeriodicWork(
        "refresh",
        ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(network).build(),
    )
    work.enqueueUniqueWork(
        "changes",
        ExistingWorkPolicy.KEEP,
        OneTimeWorkRequestBuilder<SyncWorker>()
            .setInitialDelay(3, TimeUnit.SECONDS)
            .setConstraints(network)
            .build(),
    )
}

class SyncWorker(c: Context, params: WorkerParameters) : CoroutineWorker(c, params) {
    override suspend fun doWork(): Result {
        val account = Account.restore(applicationContext) ?: return Result.success()
        return try {
            account.sync()
            Result.success()
        } catch (e: ApiFailure) {
            if (e.status == 429 || e.status >= 500) Result.retry() else Result.failure()
        } catch (_: IOException) {
            Result.retry()
        }
    }
}

private fun Account.fetch(id: String): JSONObject? =
    try {
        JSONObject(request("GET", "/api/notes/$id"))
    } catch (e: ApiFailure) {
        if (e.status == 404) null else throw e
    }

class ChecklistConflict(val change: Change, val remote: JSONObject) : ApiFailure(409)

suspend fun Account.keepBoth(conflict: ChecklistConflict): String =
    withContext(Dispatchers.IO) {
        syncLock.withLock {
            val local = conflict.change.local
            if (Account.active(context) != key) throw ApiFailure(401)
            // Never publish a stale snapshot as the original. Recheck access and the reviewed list.
            val fresh = fetch(local.id) ?: throw ApiFailure(409)
            if (
                fresh.rows("items").toString() != conflict.remote.rows("items").toString() ||
                    fresh.optBoolean("locked") ||
                    !fresh.isNull("trashedAt") ||
                    fresh.optString("role") == "viewer" ||
                    fresh.optString("type") != "list"
            )
                throw ApiFailure(409)
            val copy = newNote(true)
            for (field in
                listOf(
                    "title",
                    "bodyHtml",
                    "color",
                    "background",
                    "labelIds",
                    "pinned",
                    "archived",
                    "reminder",
                    "items",
                )) if (local.has(field)) copy.put(field, local.opt(field))
            val draft = copy.cloneNote()
            draft.rows("items").forEach { it.put("id", java.util.UUID.randomUUID().toString()) }
            db.keepBoth(ChecklistConflict(conflict.change, fresh), draft)
            schedule(context)
            draft.id
        }
    }

private fun Account.push(change: Change) {
    val n = change.local
    val path = "/api/notes/${n.id}"
    val remote = fetch(n.id)
    if (n.optBoolean("purge")) {
        if (remote != null) {
            if (remote.isNull("trashedAt")) {
                if (!n.optBoolean("discard")) throw ApiFailure(409)
                // An empty note the editor left behind. If another device has written in it
                // meanwhile, it is not empty any more and stays.
                if (!remote.isBlankNote()) {
                    db.ack(change, remote)
                    return
                }
                request("POST", "$path/trash")
            }
            request("DELETE", path)
        }
        db.ack(change, null)
        return
    }
    var base = change.base
    if (remote == null) {
        if (base != null && !base.optBoolean("_creating")) throw ApiFailure(409)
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
        base = create
    }
    base = base ?: throw ApiFailure(409)
    if (!base.isNull("trashedAt") && n.isNull("trashedAt") && remote?.isNull("trashedAt") == false)
        request("POST", "$path/restore")
    if (
        base.optString("type") != n.optString("type") &&
            remote?.optString("type") != n.optString("type")
    ) {
        val before = remote ?: fetch(n.id) ?: throw ApiFailure(409)
        if (
            n.optString("type") == "text" &&
                (before.optString("bodyHtml") != base.optString("bodyHtml") ||
                    before.rows("items").toString() != base.rows("items").toString())
        )
            throw ApiFailure(409)
        val converted =
            JSONObject(
                request(
                    "POST",
                    "$path/convert",
                    obj("to" to n.getString("type"), "keepText" to true),
                )
            )
        if (n.optString("type") == "text")
            base = base.cloneNote().put("bodyHtml", converted.optString("bodyHtml"))
    }
    val patch = contentPatch(base, n)
    if (patch.length() > 0) request("PATCH", path, patch)
    val state =
        n.delta(
            base,
            "color",
            "pinned",
            "archived",
            "background",
            "position",
            "isTemplate",
            "pendingShareAt",
        )
    if (state.length() > 0) request("PATCH", "$path/state", state)
    if (
        n.optString("type") == "list" && n.rows("items").toString() != base.rows("items").toString()
    )
        syncItems(path, change, base, n, fetch(n.id) ?: throw ApiFailure(409))
    for (id in base.ids() - n.ids()) request("DELETE", "$path/labels/$id")
    for (id in n.ids() - base.ids()) request("PUT", "$path/labels/$id")
    if (base.optJSONObject("reminder")?.toString() != n.optJSONObject("reminder")?.toString()) {
        val reminder = n.optJSONObject("reminder")
        if (reminder == null) request("DELETE", "$path/reminder")
        else request("PUT", "$path/reminder", reminder)
    }
    if (!n.isNull("trashedAt") && base.isNull("trashedAt")) request("POST", "$path/trash")
    db.ack(change, fetch(n.id) ?: throw ApiFailure(409))
}

private fun Account.syncItems(
    path: String,
    change: Change,
    base: JSONObject,
    next: JSONObject,
    remote: JSONObject,
) {
    val prefs = context.getSharedPreferences(key, Context.MODE_PRIVATE)
    fun resolved(id: String) = prefs.getString(id, id)!!
    val before = base.rows("items").associateBy { it.id }
    val current = remote.rows("items").associateBy { it.id }
    val items = next.rows("items")
    val ids = items.map { resolved(it.id) }
    val reordered = ids != before.keys.toList()
    // Check the entire list before deleting or reordering a single item.
    val local = ids.zip(items).toMap()
    if (
        remote.optString("type") != "list" ||
            remote.optBoolean("locked") ||
            !remote.isNull("trashedAt") ||
            remote.optString("role") == "viewer"
    )
        throw ApiFailure(409)
    for ((id, original) in before) {
        val theirs = current[id]
        val ours = local[id]
        val conflict =
            when {
                theirs == null -> ours != null
                ours == null ->
                    listOf("text", "html", "checked", "indent").any {
                        theirs.opt(it) != original.opt(it)
                    }
                else ->
                    listOf("text", "html", "checked", "indent").any {
                        ours.opt(it) != original.opt(it) &&
                            theirs.opt(it) != original.opt(it) &&
                            theirs.opt(it) != ours.opt(it)
                    }
            }
        if (conflict) throw ChecklistConflict(change, remote)
    }
    for (id in before.keys - ids.toSet()) {
        if (id !in current) continue
        request("DELETE", "$path/items/$id")
    }
    items.forEachIndexed { i, item ->
        val id = resolved(item.id)
        val original = before[id] ?: JSONObject()
        val data = item.delta(original, "text", "checked", "indent")
        if (
            item.optString("html").isNotEmpty() &&
                item.optString("html") != original.optString("html")
        )
            data.put("html", item.optString("html"))
        if (reordered) data.put("position", "a0" + i.toString().padStart(6, '0') + "V")
        if (id in current) {
            if (data.length() > 0) request("PATCH", "$path/items/$id", data)
        } else {
            if (id in before) throw ApiFailure(409)
            val position = "a0" + i.toString().padStart(6, '0') + "V" + id.replace("-", "") + "V"
            data.put("position", position)
            val added =
                current.values.singleOrNull { it.optString("position") == position }
                    ?: JSONObject(request("POST", "$path/items", data))
            check(prefs.edit().putString(id, added.id).commit())
        }
    }
}

private fun Account.transfer(data: JSONObject) {
    val id = data.id
    val kind = data.getString("kind")
    val target = data.getString("note")
    val replacing = data.has("replace")
    val path =
        if (replacing) "/api/attachments/${data.getString("replace")}/drawing"
        else "/api/notes/$target/$kind" + if (kind == "drawings") "" else "?id=$id"
    val form = MultipartBody.Builder().setType(MultipartBody.FORM)
    if (data.has("drawing")) form.addFormDataPart("drawing", data.getString("drawing"))
    form.addFormDataPart(
        "file",
        data.getString("name"),
        file(id).asRequestBody(data.getString("mime").toMediaType()),
    )
    val prefs = context.getSharedPreferences(key, Context.MODE_PRIVATE)
    val pending = "sending-$id"
    if (kind == "drawings" && !replacing) {
        if (prefs.contains(pending)) {
            val previous = prefs.getStringSet(pending, emptySet())!!
            val matches =
                fetch(target)?.rows("attachments").orEmpty().filter {
                    it.optString("kind") == "drawing" && it.id !in previous
                }
            if (
                matches.any {
                    request("GET", "/api/attachments/${it.id}/drawing")
                        .contains(data.getString("drawing"))
                }
            ) {
                db.uploaded(id)
                return
            }
            if (matches.isNotEmpty()) throw ApiFailure(409)
        }
        val prior = fetch(target)?.rows("attachments") ?: throw ApiFailure(409)
        check(prefs.edit().putStringSet(pending, prior.map { it.id }.toSet()).commit())
    }
    send(if (replacing) "PUT" else "POST", path, form.build()) { it.string() }
    db.uploaded(id)
    prefs.edit().remove(pending).apply()
    file(id).delete()
}

suspend fun Account.sync() =
    withContext(Dispatchers.IO) {
        syncLock.withLock {
            if (Account.active(context) != key) return@withLock
            var failure: IOException? = null
            for (entry in db.pending()) try {
                push(entry)
            } catch (e: ApiFailure) {
                if (e.status == 401 || e.status >= 500) throw e
                if (failure !is ChecklistConflict) failure = e
            }
            for (data in db.uploads()) try {
                transfer(data)
            } catch (e: ApiFailure) {
                if (failure !is ChecklistConflict) failure = e
            }
            val notes =
                listOf("active", "archived", "trash", "templates")
                    .flatMap { JSONArray(request("GET", "/api/notes?view=$it")).entriesList() }
                    .distinctBy { it.id }
            val labels = JSONArray(request("GET", "/api/labels")).entriesList()
            db.refresh(notes, labels)
            if (Account.active(context) == key) {
                notes.forEach { updateAlarm(it) }
                NotesWidget.refresh(context)
            }
            val prefs = context.getSharedPreferences(key, Context.MODE_PRIVATE)
            for (a in notes.flatMap { it.rows("attachments") }) {
                val file = file(a.id)
                val stamp = a.optString("updatedAt")
                if (file.exists() && prefs.getString("cache-" + a.id, null) == stamp) continue
                val temp = java.io.File(file.parentFile, file.name + ".part")
                send("GET", "/api/attachments/${a.id}/file", null) { body ->
                    temp.outputStream().use { body.byteStream().copyTo(it) }
                }
                if (!temp.renameTo(file)) throw IOException()
                prefs.edit().putString("cache-" + a.id, stamp).apply()
            }
            failure?.let { throw it }
        }
    }
