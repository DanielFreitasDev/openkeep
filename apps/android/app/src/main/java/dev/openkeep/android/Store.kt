package dev.openkeep.android

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

data class Change(val local: JSONObject, val base: JSONObject?, val revision: Long)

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
class Store(c: Context, key: String) : SQLiteOpenHelper(c, "notes-$key.db", null, 3) {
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
            // The server gives a label made here an id of its own. Here it keeps the first one.
            db.execSQL("CREATE TABLE label_ids(mine TEXT PRIMARY KEY, real TEXT NOT NULL)")
        }
    }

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

    fun notes() = read("SELECT value FROM notes ORDER BY rowid DESC")

    fun labels() = read("SELECT value FROM labels")

    fun uploads() = read("SELECT value FROM uploads")

    fun upload(data: JSONObject) =
        writableDatabase.execSQL(
            "INSERT INTO uploads VALUES(?,?)",
            arrayOf(data.id, data.toString()),
        )

    fun uploaded(id: String) = writableDatabase.delete("uploads", "id=?", arrayOf(id))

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

    fun save(n: JSONObject) = transaction {
        execSQL("INSERT OR IGNORE INTO notes(id,value) VALUES(?,?)", arrayOf(n.id, n.toString()))
        execSQL(
            "UPDATE notes SET value=?,rev=rev+1,dirty=1 WHERE id=?",
            arrayOf(n.toString(), n.id),
        )
    }

    // Persist exactly what the first POST will send before it can reach the server.
    fun startCreate(n: JSONObject, sent: JSONObject) {
        writableDatabase.execSQL(
            "UPDATE notes SET base=? WHERE id=? AND base IS NULL",
            arrayOf(sent.cloneNote().put("_creating", true).toString(), n.id),
        )
    }

    fun ack(change: Change, canonical: JSONObject?) = transaction {
        val id = change.local.id
        if (canonical == null)
            delete("notes", "id=? AND rev=?", arrayOf(id, change.revision.toString()))
        else {
            execSQL("UPDATE notes SET base=? WHERE id=?", arrayOf(canonical.toString(), id))
            execSQL(
                "UPDATE notes SET value=?,dirty=0 WHERE id=? AND rev=?",
                arrayOf<Any>(canonical.toString(), id, change.revision),
            )
        }
    }

    // Replace only the reviewed revision. If a second window edited it, roll back both writes.
    fun keepBoth(conflict: ChecklistConflict, copy: JSONObject) = transaction {
        val change = conflict.change
        val removed =
            delete(
                "notes",
                "id=? AND dirty=1 AND rev=? AND value=?",
                arrayOf(change.local.id, change.revision.toString(), change.local.toString()),
            )
        if (removed != 1) throw ApiFailure(409)
        val canonical = conflict.remote.toString()
        execSQL(
            "INSERT INTO notes(id,value,base) VALUES(?,?,?)",
            arrayOf(change.local.id, canonical, canonical),
        )
        execSQL(
            "INSERT INTO notes(id,value,rev,dirty) VALUES(?,?,1,1)",
            arrayOf(copy.id, copy.toString()),
        )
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
                            while (it.moveToNext())
                                add(Triple(it.getString(0), it.getString(1), it.getString(2)))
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
                    while (it.moveToNext())
                        add(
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
                "INSERT OR REPLACE INTO label_ids VALUES(?,?)",
                arrayOf(change.id, labelIds()[real] ?: real),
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

    /** The ids the server knows the labels made here by. */
    fun labelIds(): Map<String, String> =
        readableDatabase.rawQuery("SELECT mine,real FROM label_ids", null).use {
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
        execSQL(
            "DELETE FROM label_ids WHERE mine NOT IN (SELECT id FROM labels UNION SELECT id FROM label_changes)"
        )
        delete("notes", "dirty=0", null)
        for (n in notes) {
            val value = n.toString()
            execSQL(
                "INSERT OR IGNORE INTO notes(id,value,base) VALUES(?,?,?)",
                arrayOf(n.id, value, value),
            )
        }
    }
}
