package dev.openkeep.android

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

data class Change(val local: JSONObject, val base: JSONObject?, val revision: Long)

/** Where the base of a note has what was sent last. */
internal const val SENT = "_sent"

/** Where a note has the people whom the server would not have on it. */
internal const val REFUSED = "refused"

/** Something done to a label that the server is yet to hear of. */
internal class LabelChange(val id: String, val kind: String, val name: String) {
    companion object {
        const val CREATE = "create"
        const val RENAME = "rename"
        const val DELETE = "delete"
    }
}

// The local projection and its first unsent server base live in the same row.
// An acknowledgement may advance the base but must never replace a later edit.
class Store internal constructor(private val c: Context, key: String) :
    SQLiteOpenHelper(c, "notes-$key.db", null, 3) {
    companion object {
        private val stores = HashMap<String, Store>()

        /**
         * The store of the account [key]. The whole app shares it: two of them could both find that
         * the file has yet to be set up, and what one writes would lock out the other.
         */
        fun of(c: Context, key: String): Store =
            synchronized(stores) { stores.getOrPut(key) { Store(c.applicationContext, key) } }
    }

    init {
        // A reminder that goes off must not have to wait until a sync has written what it brought.
        setWriteAheadLoggingEnabled(true)
    }

    /**
     * Deletes the file. Nobody can open it in between; whoever looks into it later gets a new one.
     */
    fun delete() =
        synchronized(this) {
            close()
            c.deleteDatabase(databaseName)
        }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE notes(id TEXT PRIMARY KEY, value TEXT NOT NULL, base TEXT, rev INTEGER DEFAULT 0, dirty INTEGER DEFAULT 0)"
        )
        db.execSQL("CREATE TABLE labels(id TEXT PRIMARY KEY, value TEXT NOT NULL)")
        onUpgrade(db, 1, 3)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2)
            db.execSQL("CREATE TABLE uploads(id TEXT PRIMARY KEY,value TEXT NOT NULL)")
        if (oldVersion < 3) {
            db.execSQL("CREATE TABLE label_changes(id TEXT PRIMARY KEY, kind TEXT NOT NULL)")
            // The server may give what was made here an id of its own. Here it keeps the first one.
            db.execSQL("CREATE TABLE ids(mine TEXT PRIMARY KEY, real TEXT NOT NULL)")
            // Whom the server would not have on a note, and why.
            db.execSQL(
                "CREATE TABLE refused(note TEXT, email TEXT, reason TEXT NOT NULL, PRIMARY KEY(note, email))"
            )
            // What the server has of a note's attachments, which edits to the note leave alone.
            db.execSQL("ALTER TABLE notes ADD COLUMN media TEXT NOT NULL DEFAULT '[]'")
            val notes =
                db.rawQuery("SELECT value FROM notes", null).use {
                    buildList { while (it.moveToNext()) add(JSONObject(it.getString(0))) }
                }
            for (note in notes) db.execSQL(
                "UPDATE notes SET media=? WHERE id=?",
                arrayOf(note.media(), note.id),
            )
        }
    }

    private fun JSONObject.media() = (optJSONArray("attachments") ?: JSONArray()).toString()

    private fun transaction(block: SQLiteDatabase.() -> Unit) =
        writableDatabase.run {
            beginTransaction()
            try {
                block()
                setTransactionSuccessful()
            } finally {
                endTransaction()
            }
        }

    private fun read(sql: String, vararg args: String) =
        readableDatabase.rawQuery(sql, args).use { cursor ->
            buildList { while (cursor.moveToNext()) add(JSONObject(cursor.getString(0))) }
        }

    /**
     * The notes, each with its attachments as they will be once the server has heard of it all, and
     * with the people whom it could not be shared with.
     */
    fun notes(): List<JSONObject> {
        val rows = mutableListOf<Pair<String, String>>()
        var waiting = emptyMap<String, List<JSONObject>>()
        var refused = emptyMap<String, List<JSONObject>>()
        transaction {
            rawQuery("SELECT value,media FROM notes ORDER BY rowid DESC", null).use {
                while (it.moveToNext()) rows.add(it.getString(0) to it.getString(1))
            }
            waiting = uploads().groupBy { it.getString("note") }
            refused = refusals().groupBy { it.getString("note") }
        }
        return rows.map { (value, media) ->
            val note = JSONObject(value)
            // Somebody who is put on the note once more gets another chance.
            val people = note.sharees()
            val without = refused[note.id].orEmpty().filter { it.getString("email") !in people }
            note.put(REFUSED, if (without.isEmpty()) null else JSONArray(without))
            val stored = JSONArray(media).entriesList()
            note.put("attachments", JSONArray(attachments(stored, waiting[note.id].orEmpty())))
        }
    }

    /** Whom the server would not have on which note, and why. */
    private fun refusals() =
        readableDatabase
            .rawQuery("SELECT note,email,reason FROM refused ORDER BY rowid", null)
            .use {
                buildList {
                    while (it.moveToNext()) add(
                        obj(
                            "note" to it.getString(0),
                            "email" to it.getString(1),
                            "reason" to it.getString(2),
                        )
                    )
                }
            }

    /** The server will not have the person with the address [email] on [note]. */
    fun refuse(note: String, email: String, reason: String) =
        writableDatabase.execSQL(
            "INSERT OR REPLACE INTO refused VALUES(?,?,?)",
            arrayOf(note, email, reason),
        )

    /** Forgets whom the server would not have on [note]. */
    fun forgive(note: String) = writableDatabase.delete("refused", "note=?", arrayOf(note))

    /** The notes that have a reminder, without their attachments. */
    fun reminded() = read("SELECT value FROM notes WHERE value LIKE '%\"reminder\":{%'")

    fun labels() = read("SELECT value FROM labels")

    /** What has yet to happen to the attachments on the server, in that order. */
    fun uploads() = read("SELECT value FROM uploads ORDER BY rowid")

    /** Adds a change to an attachment, or has it say something else in the place that it has. */
    fun upload(data: JSONObject) = transaction {
        val row = ContentValues().apply { put("value", data.toString()) }
        if (update("uploads", row, "id=?", arrayOf(data.id)) > 0) return@transaction
        row.put("id", data.id)
        insertOrThrow("uploads", null, row)
    }

    fun dropUpload(id: String) = writableDatabase.delete("uploads", "id=?", arrayOf(id))

    /**
     * The server has heard of [change]. That left it with the attachment [stored], if any, which it
     * knows as [real].
     */
    fun uploaded(change: JSONObject, stored: JSONObject? = null, real: String? = null) {
        transaction {
            delete("uploads", "id=?", arrayOf(change.id))
            if (stored != null && real != null && real != stored.id)
                execSQL("INSERT OR REPLACE INTO ids VALUES(?,?)", arrayOf(stored.id, real))
            val note = change.getString("note")
            val media =
                rawQuery("SELECT media FROM notes WHERE id=?", arrayOf(note)).use {
                    if (it.moveToFirst()) JSONArray(it.getString(0)).entriesList() else emptyList()
                }
            val old = setOf(change.optString("replace"), stored?.id)
            val next = JSONArray(media.filterNot { it.id in old } + listOfNotNull(stored))
            execSQL("UPDATE notes SET media=? WHERE id=?", arrayOf(next.toString(), note))
        }
    }

    fun isTrashed(id: String) =
        read("SELECT value FROM notes WHERE id=?", id).any { !it.isNull("trashedAt") }

    /** Whether the server may have yet to hear of the note [id] at all. */
    fun isUnsent(id: String) =
        readableDatabase
            .rawQuery("SELECT base FROM notes WHERE id=? AND dirty=1", arrayOf(id))
            .use {
                it.moveToFirst() &&
                    it.getString(0)?.let { base -> JSONObject(base).has("_creating") } != false
            }

    fun pending() =
        readableDatabase
            .rawQuery("SELECT value,base,rev FROM notes WHERE dirty=1 ORDER BY rowid", null)
            .use {
                buildList {
                    while (it.moveToNext()) add(
                        Change(
                            JSONObject(it.getString(0)),
                            it.getString(1)?.let(::JSONObject),
                            it.getLong(2),
                        )
                    )
                }
            }

    /** Keeps the note [n], which may be new here. */
    fun save(n: JSONObject) = transaction {
        execSQL("INSERT OR IGNORE INTO notes(id,value) VALUES(?,?)", arrayOf(n.id, n.toString()))
        change(n)
    }

    /**
     * Keeps [n], which was a note of this device before. The latest sync may have changed that one,
     * unknown to whoever changed it here: [known] tells what they know of the server's version. A
     * note that is gone by now stays so.
     */
    fun save(n: JSONObject, known: (JSONObject) -> JSONObject) = transaction {
        val synced = read("SELECT base FROM notes WHERE id=? AND dirty=0 AND base NOT NULL", n.id)
        for (base in synced) execSQL(
            "UPDATE notes SET base=? WHERE id=?",
            arrayOf(known(base).toString(), n.id),
        )
        change(n)
    }

    private fun SQLiteDatabase.change(n: JSONObject) =
        execSQL(
            "UPDATE notes SET value=?,rev=rev+1,dirty=1 WHERE id=?",
            arrayOf(n.toString(), n.id),
        )

    // Persist exactly what the first POST will send before it can reach the server.
    fun startCreate(n: JSONObject, sent: JSONObject) {
        writableDatabase.execSQL(
            "UPDATE notes SET base=? WHERE id=? AND base IS NULL",
            arrayOf(sent.cloneNote().put("_creating", true).toString(), n.id),
        )
    }

    /**
     * The server may have this [news] of the note [id] from now on, even if its answer never
     * arrives: words by field or by item, and the addresses of new people.
     */
    fun sending(id: String, news: JSONObject) = transaction {
        val base = read("SELECT base FROM notes WHERE id=? AND base NOT NULL", id).firstOrNull()
        if (base == null) return@transaction
        val sent = base.optJSONObject(SENT) ?: JSONObject()
        for (key in news.keys()) sent.put(key, news.get(key))
        execSQL("UPDATE notes SET base=? WHERE id=?", arrayOf(base.put(SENT, sent).toString(), id))
    }

    /** The note as the server has it, but for a reminder that is further along [here]. */
    private fun JSONObject.taken(here: JSONObject?) = apply {
        if (here != null && reminder()?.lagsBehind(here) == true) put("reminder", here)
    }

    /**
     * The server has [change] and what [canonical] tells of it, or the note is gone there. If it
     * has changed here once more by then, that was done to a note of which only so much was
     * [known].
     */
    fun ack(change: Change, canonical: JSONObject?, known: (JSONObject) -> JSONObject = { it }) =
        transaction {
            val id = change.local.id
            canonical?.taken(change.local.reminder())
            if (canonical == null) {
                val gone =
                    delete("notes", "id=? AND rev=?", arrayOf(id, change.revision.toString()))
                // What was still to be attached to it goes along.
                if (gone > 0) delete("uploads", "value LIKE ?", arrayOf("%\"note\":\"$id\"%"))
            } else {
                val row =
                    ContentValues().apply {
                        put("value", canonical.toString())
                        put("base", canonical.toString())
                        put("media", canonical.media())
                        put("dirty", 0)
                    }
                if (update("notes", row, "id=? AND rev=?", arrayOf(id, "${change.revision}")) == 0)
                    execSQL(
                        "UPDATE notes SET base=?,media=? WHERE id=?",
                        arrayOf(known(canonical).toString(), canonical.media(), id),
                    )
            }
        }

    fun createLabel(name: String): JSONObject {
        val label = obj("id" to UUID.randomUUID().toString(), "name" to name)
        transaction {
            execSQL("INSERT INTO labels VALUES(?,?)", arrayOf(label.id, label.toString()))
            execSQL("INSERT INTO label_changes VALUES(?,?)", arrayOf(label.id, LabelChange.CREATE))
        }
        return label
    }

    fun renameLabel(id: String, name: String) = transaction {
        val label = read("SELECT value FROM labels WHERE id=?", id).firstOrNull()
        if (label != null) {
            execSQL(
                "UPDATE labels SET value=? WHERE id=?",
                arrayOf(label.put("name", name).toString(), id),
            )
            execSQL(
                "INSERT OR IGNORE INTO label_changes VALUES(?,?)",
                arrayOf(id, LabelChange.RENAME),
            )
        }
    }

    /** Deletes a label with the ones inside it and takes them off the notes, as the server does. */
    fun deleteLabel(id: String) = transaction {
        val unsent =
            delete("label_changes", "id=? AND kind=?", arrayOf(id, LabelChange.CREATE)) == 1
        for (label in labels().within(id)) {
            delete("labels", "id=?", arrayOf(label))
            delete("label_changes", "id=?", arrayOf(label))
            fun without(note: String) =
                JSONObject(note).run { put("labelIds", JSONArray(ids() - label)) }.toString()
            val tagged =
                rawQuery(
                        "SELECT id,value,base FROM notes WHERE value LIKE ?1 OR base LIKE ?1",
                        arrayOf("%$label%"),
                    )
                    .use {
                        buildList {
                            while (it.moveToNext()) add(
                                Triple(it.getString(0), it.getString(1), it.getString(2))
                            )
                        }
                    }
            for ((note, value, base) in tagged) execSQL(
                "UPDATE notes SET value=?,base=? WHERE id=?",
                arrayOf(without(value), base?.let(::without), note),
            )
        }
        if (!unsent)
            execSQL("INSERT INTO label_changes VALUES(?,?)", arrayOf(id, LabelChange.DELETE))
    }

    internal fun labelChanges() =
        readableDatabase
            .rawQuery(
                "SELECT c.id,kind,value FROM label_changes c LEFT JOIN labels l ON l.id=c.id ORDER BY c.rowid",
                null,
            )
            .use {
                buildList {
                    while (it.moveToNext()) add(
                        LabelChange(
                            it.getString(0),
                            it.getString(1),
                            it.getString(2)?.let(::JSONObject)?.name.orEmpty(),
                        )
                    )
                }
            }

    /**
     * The server has [change] now, and knows a new label as [real]. What was done to the label in
     * the meantime still has to go there.
     */
    internal fun labelSent(change: LabelChange, real: String? = null) = transaction {
        if (real != null)
            execSQL(
                "INSERT OR REPLACE INTO ids VALUES(?,?)",
                arrayOf(change.id, realIds()[real] ?: real),
            )
        val label = read("SELECT value FROM labels WHERE id=?", change.id).firstOrNull()
        val next =
            when {
                change.kind == LabelChange.DELETE -> null
                label == null -> LabelChange.DELETE
                label.name != change.name -> LabelChange.RENAME
                else -> null
            }
        if (next == null) delete("label_changes", "id=?", arrayOf(change.id))
        else execSQL("INSERT OR REPLACE INTO label_changes VALUES(?,?)", arrayOf(change.id, next))
    }

    /** The server will not have [change]. The next [refresh] brings its own version back. */
    internal fun labelRefused(change: LabelChange) {
        if (change.kind == LabelChange.CREATE) deleteLabel(change.id)
        else writableDatabase.delete("label_changes", "id=?", arrayOf(change.id))
    }

    /** The ids the server knows the labels and drawings by that were made here. */
    fun realIds(): Map<String, String> =
        readableDatabase.rawQuery("SELECT mine,real FROM ids", null).use {
            buildMap { while (it.moveToNext()) put(it.getString(0), it.getString(1)) }
        }

    fun refresh(notes: List<JSONObject>, labels: List<JSONObject>) = transaction {
        val changes = labelChanges().associateBy { it.id }
        val unsent = labels().filter { changes[it.id]?.kind == LabelChange.CREATE }
        val gone =
            changes.values
                .filter { it.kind == LabelChange.DELETE }
                .flatMapTo(HashSet()) { labels.within(it.id) }
        delete("labels", null, null)
        for (label in labels.filterNot { it.id in gone } + unsent) {
            if (changes[label.id]?.kind == LabelChange.RENAME)
                label.put("name", changes.getValue(label.id).name)
            execSQL("INSERT INTO labels VALUES(?,?)", arrayOf(label.id, label.toString()))
        }
        val kept = HashSet(changes.keys)
        (labels + unsent + notes.flatMap { it.rows("attachments") }).mapTo(kept) { it.id }
        for (waiting in uploads()) kept.addAll(listOf(waiting.id, waiting.optString("replace")))
        for (mine in realIds().keys - kept) delete("ids", "mine=?", arrayOf(mine))
        val reminders = reminded().associate { it.id to it.reminder() }
        delete("notes", "dirty=0", null)
        for (n in notes) {
            val value = n.taken(reminders[n.id]).toString()
            execSQL(
                "INSERT OR IGNORE INTO notes(id,value,base) VALUES(?,?,?)",
                arrayOf(n.id, value, value),
            )
            execSQL("UPDATE notes SET media=? WHERE id=?", arrayOf(n.media(), n.id))
        }
        val there = notes.filter { it.isNull("trashedAt") }.associateBy { it.id }
        for (refusal in refusals()) {
            val note = refusal.getString("note")
            val email = refusal.getString("email")
            if (there[note]?.sharees()?.contains(email) != false)
                delete("refused", "note=? AND email=?", arrayOf(note, email))
        }
    }
}
