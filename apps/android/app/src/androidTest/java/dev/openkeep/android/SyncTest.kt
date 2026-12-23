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
import org.junit.Test

class SyncTest {
    private val c = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun survivesLateAckAndMigration() {
        for (version in 1..2) {
            val key = UUID.randomUUID().toString()
            val name = "notes-$key.db"
            c.openOrCreateDatabase(name, 0, null).use {
                it.execSQL(
                    "CREATE TABLE notes(id TEXT PRIMARY KEY, value TEXT NOT NULL, base TEXT, rev INTEGER DEFAULT 0, dirty INTEGER DEFAULT 0)"
                )
                it.execSQL("CREATE TABLE labels(id TEXT PRIMARY KEY, value TEXT NOT NULL)")
                if (version > 1)
                    it.execSQL("CREATE TABLE uploads(id TEXT PRIMARY KEY,value TEXT NOT NULL)")
                it.execSQL(
                    "INSERT INTO notes(id,value,dirty) VALUES('1','{\"id\":\"1\",\"title\":\"draft\"}',1)"
                )
                it.version = version
            }
            Store(c, key).use { db ->
                assertTrue(db.uploads().isEmpty())
                assertTrue(db.labelChanges().isEmpty())
                assertTrue(db.labelIds().isEmpty())
                val old = db.pending().single()
                assertEquals("draft", old.local.getString("title"))
                db.save(old.local.cloneNote().put("title", "edited"))
                db.ack(old, old.local)
            }
            Store(c, key).use {
                assertEquals("edited", it.pending().single().local.getString("title"))
            }
            c.deleteDatabase(name)
        }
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
        val (blank, written) =
            listOf(newNote(), newNote()).map { it.id.also { _ -> a.db.save(it) } }
        a.sync()
        a.request("PATCH", "/api/notes/$written", obj("title" to "Not empty"))
        fun local(id: String) = a.db.notes().find { it.id == id }
        for (id in listOf(blank, written)) a.db.save(
            local(id)!!.cloneNote().put("purge", true).put("discard", true)
        )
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

    @Test
    fun labelsAreMadeRenamedAndDeletedWithoutAConnection(): Unit = runBlocking {
        val a = login()
        val name = "Label " + UUID.randomUUID().toString().take(8)
        fun onServer() =
            JSONArray(a.request("GET", "/api/labels")).entriesList().filter {
                it.name.startsWith(name)
            }
        val label = a.db.createLabel(name)
        val note = newNote().put("title", name).put("labelIds", JSONArray().put(label.id))
        a.db.save(note)
        a.db.renameLabel(label.id, "$name again")
        assertTrue("nothing has been sent", onServer().isEmpty())
        a.sync()
        assertEquals("$name again", onServer().single().name)
        fun read() = a.db.notes().single { it.id == note.id }
        assertEquals("the device goes on with its own id", setOf(label.id), read().ids())
        assertTrue(a.db.labels().any { it.id == label.id })
        a.db.renameLabel(label.id, "$name once more")
        a.sync()
        assertEquals("$name once more", onServer().single().name)
        a.db.deleteLabel(label.id)
        assertTrue(read().ids().isEmpty())
        a.sync()
        assertTrue(onServer().isEmpty())
        assertTrue(a.db.labels().none { it.id == label.id })
        assertTrue(a.db.labelChanges().isEmpty())
        // One that comes and goes before anyone else hears of it.
        a.db.deleteLabel(a.db.createLabel(name).id)
        assertTrue(a.db.labelChanges().isEmpty())
        discard(a, note.id)
    }

    @Test
    fun aLabelMadeElsewhereWithTheSameNameServesAsWell(): Unit = runBlocking {
        val a = login()
        val name = "Twin " + UUID.randomUUID().toString().take(8)
        val theirs = JSONObject(a.request("POST", "/api/labels", obj("name" to name.uppercase())))
        val ours = a.db.createLabel(name)
        val note = newNote().put("title", name).put("labelIds", JSONArray().put(ours.id))
        a.db.save(note)
        a.sync()
        val labels = JSONArray(a.request("GET", "/api/labels")).entriesList()
        assertEquals(1, labels.count { it.name.equals(name, ignoreCase = true) })
        assertEquals(1, a.db.labels().count { it.name.equals(name, ignoreCase = true) })
        assertEquals(setOf(ours.id), a.db.notes().single { it.id == note.id }.ids())
        a.request("DELETE", "/api/labels/" + theirs.id)
        discard(a, note.id)
    }

    @Test
    fun aSettingChangedWithoutAConnectionStaysUntilTheServerHasIt(): Unit = runBlocking {
        val a = login()
        a.sync()
        val before = a.setting("addItemsToBottom")
        a.set("addItemsToBottom", !before)
        a.pullSettings()
        assertEquals("not yet sent, so not taken back", !before, a.setting("addItemsToBottom"))
        a.sync()
        fun remote() = JSONObject(a.request("GET", "/api/settings")).getBoolean("addItemsToBottom")
        assertEquals(!before, remote())
        a.request("PATCH", "/api/settings", obj("addItemsToBottom" to before))
        a.sync()
        assertEquals("changed elsewhere since", before, a.setting("addItemsToBottom"))
    }

    @Test
    fun leavingASharedNoteWaitsForAsLongAsItCanBeUndone(): Unit = runBlocking {
        val owner = login(1, fresh = true)
        val note = newNote().put("title", "Shared " + UUID.randomUUID().toString().take(8))
        owner.db.save(note)
        owner.sync()
        val path = "/api/notes/" + note.id
        val a = login(2, fresh = true)
        owner.request("POST", "$path/collaborators", obj("email" to a.email))
        a.sync()
        fun mine() = a.db.notes().find { it.id == note.id }
        fun people() = JSONObject(owner.request("GET", path)).rows("collaborators").size
        fun trash(at: Instant?) =
            a.db.save(mine()!!.cloneNote().put("trashedAt", at?.toString() ?: JSONObject.NULL))
        assertNotEquals("owner", mine()!!.getString("role"))
        trash(Instant.now())
        a.sync()
        assertEquals("there is still time to undo it", 2, people())
        assertFalse(mine()!!.isNull("trashedAt"))
        trash(null)
        a.sync()
        assertEquals(2, people())
        assertTrue(mine()!!.isNull("trashedAt"))
        trash(Instant.now().minusSeconds(11))
        a.sync()
        assertEquals(1, people())
        assertNull(mine())
        owner.request("POST", "$path/trash")
        owner.request("DELETE", path)
    }

    private fun discard(a: Account, id: String) {
        a.request("POST", "/api/notes/$id/trash")
        a.request("DELETE", "/api/notes/$id")
    }
}
