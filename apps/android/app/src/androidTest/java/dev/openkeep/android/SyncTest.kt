package dev.openkeep.android

import android.graphics.Bitmap
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class SyncTest {
    private val c = InstrumentationRegistry.getInstrumentation().targetContext

    private fun login(index: Int = 2, fresh: Boolean = false): Account {
        assumeTrue(InstrumentationRegistry.getArguments().getString("lab") == "true")
        val data = JSONObject(File(c.filesDir, "account$index.json").readText())
        if (!fresh)
            Account.restore(c)?.let {
                if (
                    it.url == "http://127.0.0.1:18760" &&
                        it.email == data.getString("email") &&
                        runCatching {
                                JSONObject(it.request("GET", "/api/auth/get-session"))
                                    .getJSONObject("user")
                                    .getString("id") == it.user
                            }
                            .getOrDefault(false)
                )
                    return it
            }
        return Account.signIn(
            c,
            "http://127.0.0.1:18760",
            data.getString("email"),
            data.getString("password"),
        )
    }

    @Test
    fun survivesLateAckAndMigration() {
        val key = UUID.randomUUID().toString()
        val name = "notes-$key.db"
        c.openOrCreateDatabase(name, 0, null).use {
            it.execSQL(
                "CREATE TABLE notes(id TEXT PRIMARY KEY, value TEXT NOT NULL, base TEXT, rev INTEGER DEFAULT 0, dirty INTEGER DEFAULT 0)"
            )
            it.execSQL("CREATE TABLE labels(id TEXT PRIMARY KEY, value TEXT NOT NULL)")
            it.execSQL(
                "INSERT INTO notes(id,value,dirty) VALUES('1','{\"id\":\"1\",\"title\":\"draft\"}',1)"
            )
            it.version = 1
        }
        Store(c, key).use { db ->
            assertTrue(db.uploads().isEmpty())
            val old = db.pending().single()
            assertEquals("draft", old.local.getString("title"))
            db.save(old.local.cloneNote().put("title", "edited"))
            db.ack(old, old.local)
        }
        Store(c, key).use { assertEquals("edited", it.pending().single().local.getString("title")) }
        c.deleteDatabase(name)
    }

    @Test
    fun syncAndReconcile(): Unit = runBlocking {
        val a = login()
        assertEquals(a.key, Account.restore(c)!!.key)
        val draft = newNote().put("title", "Android " + UUID.randomUUID().toString().take(6))
        val path = "/api/notes/" + draft.id
        a.db.save(draft)
        val post =
            draft.delta(
                JSONObject(),
                "id",
                "type",
                "title",
                "bodyHtml",
                "pinned",
                "color",
                "background",
            )
        a.db.startCreate(draft, post)
        a.request("POST", "/api/notes", post)
        // Simulate losing the response and editing again before restarting.
        a.db.save(draft.cloneNote().put("bodyHtml", "<p>Offline</p>"))
        Account.restore(c)!!.sync()
        fun read() = JSONObject(a.request("GET", path))
        assertTrue(read().plain().contains("Offline"))
        assertEquals(1, a.db.notes().count { it.id == draft.id })
        val original = read()
        a.db.save(original.cloneNote().put("title", "Android change"))
        a.request("PATCH", path, obj("title" to "Browser change"))
        a.sync()
        val merged = read().getString("title")
        assertTrue(merged, merged.contains("Android") && merged.contains("Browser"))
        val tag =
            JSONObject(a.request("POST", "/api/labels", obj("name" to "Test " + draft.id.take(8))))
        val reminder =
            obj("remindAt" to Instant.now().plusSeconds(3600).toString(), "timezone" to "UTC")
        a.db.save(
            read()
                .put("archived", true)
                .put("background", "music")
                .put("color", "fog")
                .put("labelIds", JSONArray().put(tag.id))
                .put("reminder", reminder)
        )
        a.sync()
        val updated = read()
        assertTrue(updated.optBoolean("archived"))
        assertEquals("music", updated.getString("background"))
        assertEquals("fog", updated.getString("color"))
        assertTrue(tag.id in updated.ids())
        assertFalse(updated.isNull("reminder"))
        a.db.save(read().put("reminder", reminder.put("rrule", "FREQ=WEEKLY")))
        a.sync()
        assertEquals("FREQ=WEEKLY", read().getJSONObject("reminder").getString("rrule"))
        val until = Instant.ofEpochMilli(System.currentTimeMillis() + 7200000)
        a.request("POST", "$path/reminder/snooze", obj("until" to until.toString()))
        a.sync()
        assertEquals(
            until,
            Instant.parse(
                a.db
                    .notes()
                    .single { it.id == draft.id }
                    .getJSONObject("reminder")
                    .getString("snoozedUntil")
            ),
        )
        a.db.save(updated.put("archived", false).put("reminder", JSONObject.NULL))
        a.sync()
        assertFalse(read().getBoolean("archived"))
        a.db.save(read().put("trashedAt", Instant.now().toString()))
        a.sync()
        assertFalse(read().isNull("trashedAt"))
        a.db.save(read().put("trashedAt", JSONObject.NULL))
        a.sync()
        assertTrue(read().isNull("trashedAt"))
        a.request("DELETE", "/api/labels/" + tag.id)
        a.request("POST", "$path/collaborators", obj("email" to "lab1@example.com"))
        val member = read().rows("collaborators").single { it.getString("role") != "owner" }
        a.request("DELETE", "$path/collaborators/" + member.getString("userId"))
        assertEquals(1, read().rows("collaborators").size)
    }

    @Test
    fun discardedNotesLeaveTheServerUnlessSomeoneWroteInThem(): Unit = runBlocking {
        val a = login()
        val (blank, written) = listOf(newNote(), newNote()).map { it.id.also { _ -> a.db.save(it) } }
        a.sync()
        a.request("PATCH", "/api/notes/$written", obj("title" to "Not empty"))
        fun local(id: String) = a.db.notes().find { it.id == id }
        for (id in listOf(blank, written))
            a.db.save(local(id)!!.cloneNote().put("purge", true).put("discard", true))
        a.sync()
        val gone = assertThrows(ApiFailure::class.java) { a.request("GET", "/api/notes/$blank") }
        assertEquals(404, gone.status)
        assertNull(local(blank))
        assertEquals("Not empty", local(written)!!.getString("title"))
        a.request("POST", "/api/notes/$written/trash")
        a.request("DELETE", "/api/notes/$written")
    }

    @Test
    fun itemsAndMedia(): Unit = runBlocking {
        val a = login()
        val n = newNote(true).put("title", "List " + UUID.randomUUID().toString().take(6))
        val item =
            obj(
                "id" to UUID.randomUUID().toString(),
                "text" to "Tea",
                "indent" to 0,
                "checked" to false,
            )
        a.db.save(n.put("items", JSONArray().put(item)))
        a.sync()
        fun read() = JSONObject(a.request("GET", "/api/notes/" + n.id))
        val fresh = read()
        assertEquals("Tea", fresh.rows("items").single().getString("text"))
        fresh.rows("items").single().put("checked", true)
        a.db.save(fresh)
        a.sync()
        assertTrue(read().rows("items").single().getBoolean("checked"))
        val picture = File(c.cacheDir, "sample.png")
        picture.outputStream().use { output ->
            Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)
                .apply { eraseColor(android.graphics.Color.YELLOW) }
                .compress(Bitmap.CompressFormat.PNG, 100, output)
        }
        a.attach(n.id, picture, "attachments", "image/png")
        a.attach(
            n.id,
            picture,
            "drawings",
            "image/png",
            obj(
                    "version" to 1,
                    "width" to 96,
                    "height" to 96,
                    "background" to "none",
                    "strokes" to JSONArray(),
                )
                .toString(),
        )
        a.attach(n.id, File(c.filesDir, "sample.m4a"), "audio", "audio/mp4")
        a.sync()
        val files = read().rows("attachments")
        assertEquals(setOf("image", "drawing", "audio"), files.map { it.getString("kind") }.toSet())
        assertTrue(files.all { a.file(it.id).length() > 0 })
        assertTrue(a.db.uploads().isEmpty())
    }

    @Test
    fun revokedSessionKeepsDraftPrivateUntilSameUserSignsIn(): Unit = runBlocking {
        val first = login()
        val draft = newNote().put("title", "Reauth " + UUID.randomUUID().toString().take(8))
        first.request("POST", "/api/auth/sign-out", JSONObject())
        first.db.save(draft)
        try {
            first.sync()
            fail("Revoked session should not write")
        } catch (e: ApiFailure) {
            assertEquals(401, e.status)
        }
        assertTrue(first.db.pending().any { it.local.id == draft.id })
        first.logout()
        val other = login(1)
        assertNotEquals(other.key, first.key)
        assertTrue(other.db.notes().none { it.id == draft.id })
        assertTrue(other.db.pending().none { it.local.id == draft.id })
        other.logout()
        val restored = login(fresh = true)
        restored.sync()
        assertEquals(
            draft.getString("title"),
            JSONObject(restored.request("GET", "/api/notes/" + draft.id)).getString("title"),
        )
        assertFalse(restored.db.pending().any { it.local.id == draft.id })
    }

    @Test
    fun preserveBothChecklistEditsAndRejectStaleDecision(): Unit = runBlocking {
        val a = login()
        val n = newNote(true).put("title", "Conflict " + UUID.randomUUID().toString().take(8))
        val item =
            obj(
                "id" to UUID.randomUUID().toString(),
                "text" to "Tea",
                "checked" to false,
                "indent" to 0,
            )
        a.db.save(n.put("items", JSONArray().put(item)))
        a.sync()
        val path = "/api/notes/" + n.id
        fun read(id: String) =
            JSONObject(a.request("GET", "/api/notes/$id")).rows("items").single().getString("text")
        val local = a.db.notes().single { it.id == n.id }
        val row = local.rows("items").single()
        row.put("text", "Green tea")
        a.db.save(local)
        a.request("PATCH", "$path/items/" + row.id, obj("text" to "Black tea"))
        suspend fun conflict(): ChecklistConflict {
            try {
                a.sync()
            } catch (e: ChecklistConflict) {
                assertEquals(n.id, e.change.local.id)
                return e
            }
            error("Expected a conflict")
        }
        val first = conflict()
        assertEquals("Black tea", read(n.id))
        row.put("text", "White tea")
        a.db.save(local)
        try {
            a.keepBoth(first)
            fail("An outdated decision must not replace a newer edit")
        } catch (e: ApiFailure) {
            assertEquals(409, e.status)
        }
        val second = conflict()
        val copy = a.keepBoth(second)
        assertNotEquals(n.id, copy)
        a.sync()
        assertEquals("Black tea", read(n.id))
        assertEquals("White tea", read(copy))
        assertEquals(2, a.db.notes().count { it.optString("title") == n.getString("title") })
    }
}
