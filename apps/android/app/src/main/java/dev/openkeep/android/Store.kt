package dev.openkeep.android

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject

data class Change(val local: JSONObject, val base: JSONObject?, val revision: Long)

// The local projection and its first unsent server base live in the same row.
// An acknowledgement may advance the base but must never replace a later edit.
class Store(c: Context, key: String) : SQLiteOpenHelper(c, "notes-$key.db", null, 2) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE notes(id TEXT PRIMARY KEY, value TEXT NOT NULL, base TEXT, rev INTEGER DEFAULT 0, dirty INTEGER DEFAULT 0)"
        )
        db.execSQL("CREATE TABLE labels(id TEXT PRIMARY KEY, value TEXT NOT NULL)")
        onUpgrade(db, 1, 2)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2)
            db.execSQL("CREATE TABLE uploads(id TEXT PRIMARY KEY,value TEXT NOT NULL)")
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

    fun refresh(notes: List<JSONObject>, labels: List<JSONObject>) = transaction {
        delete("labels", null, null)
        for (label in labels) execSQL(
            "INSERT INTO labels VALUES(?,?)",
            arrayOf(label.id, label.toString()),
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
