package dev.openkeep.android

import android.graphics.Bitmap
import android.graphics.Color
import androidx.annotation.ColorInt
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.OkHttpClient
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
                val old = obj("id" to "p", "kind" to "image", "createdAt" to "2026-12-01T10:00:00Z")
                val note = obj("id" to "2", "attachments" to JSONArray().put(old))
                it.execSQL("INSERT INTO notes(id,value) VALUES('2',?)", arrayOf("$note"))
                val upload =
                    obj("id" to "u", "note" to "2", "kind" to "attachments", "mime" to "image/png")
                if (version > 1) it.execSQL("INSERT INTO uploads VALUES('u',?)", arrayOf("$upload"))
                it.version = version
            }
            // Before Android 10 the helper of a database cannot be closed by `use`.
            Store(c, key).let { db ->
                val pictures = db.notes().single { it.id == "2" }.rows("attachments")
                assertEquals(
                    "what waited still does, and shows by now",
                    listOf("u", "p").takeLast(version),
                    pictures.map { it.id },
                )
                assertEquals(version - 1, db.uploads().size)
                assertTrue(db.labelChanges().isEmpty())
                assertTrue(db.realIds().isEmpty())
                val old = db.pending().single()
                assertEquals("draft", old.local.getString("title"))
                db.save(old.local.cloneNote().put("title", "edited"))
                db.ack(old, old.local)
                db.close()
            }
            Store(c, key).let {
                assertEquals("edited", it.pending().single().local.getString("title"))
                it.close()
            }
            c.deleteDatabase(name)
        }
    }

    @Test
    fun anAccountCanBeOpenedFromSeveralSidesAtOnce(): Unit = runBlocking {
        repeat(10) {
            val sides = List(4) { Account.temporary(c, "http://127.0.0.1:1") }
            sides.map { async(Dispatchers.IO) { it.db.notes() } }.awaitAll()
            sides[0].db.delete()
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
    fun aReminderKeepsItsRuleWhileItIsPutOffAndDone(): Unit = runBlocking {
        val a = login()
        val time = Instant.now().truncatedTo(ChronoUnit.SECONDS).plusSeconds(3600)
        val daily = obj("remindAt" to "$time", "timezone" to "UTC", "rrule" to "FREQ=DAILY")
        val note = newNote().put("title", "Daily " + UUID.randomUUID().toString().take(8))
        a.db.save(note.put("reminder", daily))
        a.sync()
        fun there() = JSONObject(a.request("GET", "/api/notes/${note.id}")).reminder()!!
        fun change(edit: JSONObject.() -> JSONObject) {
            val here = a.db.notes().single { it.id == note.id }
            a.db.save(here.cloneNote().put("reminder", here.reminder()!!.edit()))
        }
        val later = time.plusSeconds(600)
        change { snoozed(later) }
        a.sync()
        assertEquals(later, there().alarm())
        assertTrue("only this once", daily.repeats(there().put("allDay", false)))
        change { completed() }
        a.sync()
        assertEquals("FREQ=DAILY", there().getString("rrule"))
        assertFalse(there().isComplete())
        assertTrue(a.db.pending().isEmpty())
        discard(a, note.id)
    }

    @Test
    fun whoSignedInIsKnownByNameAndASyncLearnsItAnew(): Unit = runBlocking {
        val a = login(fresh = true)
        val name = a.name
        assertNotNull("the server says it at once", name)
        val note = newNote()
        a.db.save(note)
        a.name = "Somebody Else"
        a.sync()
        assertEquals(name, a.name)
        // Without a name of their own people are known by their address.
        a.name = a.email
        assertNull(a.name)
        a.name = name
        discard(a, note.id)
    }

    @Test
    fun aCompletedReminderStaysSoUntilAnOlderServerFindsOut() {
        val account = Account.temporary(c, "http://127.0.0.1:1")
        val rang = Instant.now().minusSeconds(5)
        val note = newNote()
        fun there(vararg state: Pair<String, Any?>) =
            note
                .cloneNote()
                .put("reminder", obj("remindAt" to "$rang", "timezone" to "UTC", *state))
        fun here() = account.db.notes().single().reminder()!!
        try {
            account.db.refresh(listOf(there("done" to false)), emptyList())
            assertFalse(here().isComplete())
            account.db.save(there().put("reminder", here().completed()))
            account.db.ack(account.db.pending().single(), there("done" to false))
            assertTrue(here().isComplete())
            account.db.refresh(listOf(there("done" to false)), emptyList())
            assertTrue(here().isComplete())
            account.db.refresh(listOf(there("done" to true)), emptyList())
            assertTrue("the server says so by itself", here().isNull("completedAt"))
            // One that can be told has the last word.
            val again = there("done" to false, "completedAt" to JSONObject.NULL)
            account.db.refresh(listOf(again), emptyList())
            assertFalse(here().isComplete())
        } finally {
            account.db.delete()
        }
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
    fun whatIsDeletedForeverGoesUnlessItWasRestoredElsewhere(): Unit = runBlocking {
        val a = login()
        val (gone, restored) = List(2) { newNote().put("title", "Forever $it").also(a.db::save).id }
        fun local(id: String) = a.db.notes().find { it.id == id }
        fun trash(id: String) = local(id)!!.cloneNote().put("trashedAt", "${Instant.now()}")
        a.sync()
        // Without a connection a note can go to the trash and out of there before the server hears
        // of either.
        a.db.save(trash(gone).put("purge", true))
        a.db.save(trash(restored))
        a.sync()
        val error = assertThrows(ApiFailure::class.java) { a.request("GET", "/api/notes/$gone") }
        assertEquals(404, error.status)
        assertNull(local(gone))
        a.db.save(local(restored)!!.cloneNote().put("purge", true))
        a.request("POST", "/api/notes/$restored/restore")
        a.sync()
        assertTrue(local(restored)!!.isNull("trashedAt"))
        assertTrue(a.db.pending().isEmpty())
        discard(a, restored)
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
        a.attach(n.id, picture(), "attachments", "image/png")
        a.attach(n.id, picture(), "drawings", "image/png", drawing().encode())
        val sound = File(c.filesDir, "sample.m4a").copyTo(File(c.cacheDir, "sound"), true)
        a.attach(n.id, sound, "audio", "audio/mp4")
        assertFalse("the queue has taken the file itself", sound.exists())
        fun kinds(note: JSONObject) = note.rows("attachments").map { it.getString("kind") }
        val note = { a.db.notes().single { it.id == n.id } }
        assertEquals("they show at once", listOf("audio", "drawing", "image"), kinds(note()))
        assertTrue(read().rows("attachments").isEmpty())
        a.sync()
        val files = read().rows("attachments")
        assertEquals(setOf("image", "drawing", "audio"), kinds(read()).toSet())
        assertTrue(files.all { a.file(it.id).length() > 0 })
        assertTrue(a.db.uploads().isEmpty())
        assertEquals("in the same order", listOf("audio", "drawing", "image"), kinds(note()))
        discard(a, n.id)
    }

    /** A new file with a picture in one [color], which whoever gets it may take away. */
    private fun picture(@ColorInt color: Int = Color.YELLOW) =
        File.createTempFile("sample", ".png", c.cacheDir).also { file ->
            file.outputStream().use { output ->
                Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)
                    .apply { eraseColor(color) }
                    .compress(Bitmap.CompressFormat.PNG, 100, output)
            }
        }

    /** A page with a line at each of these heights. */
    private fun drawing(vararg lines: Float) =
        DrawingPage(
            96,
            96,
            lines.map { InkStroke(Tool.Pen, Color.BLACK, 4f, floatArrayOf(8f, it, 88f, it)) },
        )

    @Test
    fun aDrawingGoesOutOnceAndKeepsItsIdHere(): Unit = runBlocking {
        val a = login()
        val note = newNote().put("title", "Drawn " + UUID.randomUUID().toString().take(8))
        a.db.save(note)
        fun keep(page: DrawingPage, of: String? = null) =
            a.attach(note.id, picture(), "drawings", "image/png", page.encode(), of).id
        fun here() = a.db.notes().single { it.id == note.id }.rows("attachments").single()
        fun lines() = DrawingPage.decode(a.strokes(here())).strokes.map { it.points[1] }
        val id = keep(drawing(10f))
        assertEquals(id, keep(drawing(10f, 20f), of = id))
        assertEquals("the server needs only the latest", 1, a.db.uploads().size)
        assertEquals(id, here().id)
        assertEquals(listOf(10f, 20f), lines())
        a.sync()
        assertEquals(id, here().id)
        assertFalse(here().optBoolean("pending"))
        // The server may know it by another id. Here nothing of that shows, not even right now.
        keep(drawing(30f), of = id)
        assertTrue(here().optBoolean("pending"))
        assertEquals(listOf(30f), lines())
        a.sync()
        assertEquals(id, here().id)
        val there = JSONObject(a.request("GET", "/api/attachments/$id/drawing"))
        assertEquals(listOf(30f), DrawingPage.decode(there).strokes.map { it.points[1] })
        a.detach(note.id, listOf(id))
        a.sync()
        assertThrows(ApiFailure::class.java) { a.request("GET", "/api/attachments/$id/drawing") }
        assertTrue("nothing more to tell apart", id !in a.db.realIds())
        discard(a, note.id)
    }

    @Test
    fun aDrawingThatVersion161HadYetToSendOpensWithoutTheServer() {
        val account = Account.temporary(c, "http://127.0.0.1:1")
        try {
            val id = UUID.randomUUID().toString()
            val change = obj("id" to id, "note" to "n", "kind" to "drawings", "mime" to "image/png")
            account.db.upload(change.put("drawing", drawing(10f).encode().toString()))
            // It may also be a newer version of one that the server has.
            for (entry in listOf(obj("id" to id), obj("id" to "there", "file" to id))) {
                val page = DrawingPage.decode(account.strokes(entry))
                assertEquals(10f, page.strokes.single().points[1])
            }
        } finally {
            account.db.delete()
            File(c.filesDir, account.key).deleteRecursively()
        }
    }

    @Test
    fun whatIsRemovedWithoutAConnectionIsGoneAfterTheNextOne(): Unit = runBlocking {
        val a = login()
        val note = newNote().put("title", "Removed " + UUID.randomUUID().toString().take(8))
        a.db.save(note)
        val sent = a.attach(note.id, picture(), "attachments", "image/png").id
        a.sync()
        val unsent = a.attach(note.id, picture(), "attachments", "image/png").id
        fun here() = a.db.notes().single { it.id == note.id }.rows("attachments").map { it.id }
        fun there() =
            JSONObject(a.request("GET", "/api/notes/" + note.id)).rows("attachments").map { it.id }
        assertEquals(listOf(unsent, sent), here())
        assertEquals(listOf(sent), there())
        a.detach(note.id, listOf(sent, unsent))
        assertTrue(here().isEmpty())
        a.sync()
        assertTrue(there().isEmpty())
        assertTrue(here().isEmpty())
        assertTrue(a.db.uploads().isEmpty())
        discard(a, note.id)
    }

    @Test
    fun picturesOfANoteGoBeforeItReachesTheTrash(): Unit = runBlocking {
        val a = login()
        val note = newNote().put("title", "Trashed " + UUID.randomUUID().toString().take(8))
        a.db.save(note)
        a.sync()
        fun here() = a.db.notes().single { it.id == note.id }
        a.attach(note.id, picture(), "attachments", "image/png")
        a.db.save(here().put("trashedAt", Instant.now().toString()))
        a.sync()
        assertTrue(a.db.uploads().isEmpty())
        val there = JSONObject(a.request("GET", "/api/notes/" + note.id))
        assertFalse(there.isNull("trashedAt"))
        assertEquals(1, there.rows("attachments").size)
        // While it is in the trash, whatever comes in addition has to wait.
        a.attach(note.id, picture(), "attachments", "image/png")
        a.sync()
        assertEquals(1, a.db.uploads().size)
        a.db.save(here().put("trashedAt", JSONObject.NULL))
        a.sync()
        assertTrue(a.db.uploads().isEmpty())
        assertEquals(2, here().rows("attachments").size)
        discard(a, note.id)
    }

    @Test
    fun checksEndUpAsTheyAreHereWhateverTheServerTakesAlong(): Unit = runBlocking {
        val a = login()
        fun item(text: String, indent: Int, checked: Boolean) =
            obj(
                "id" to UUID.randomUUID().toString(),
                "text" to text,
                "indent" to indent,
                "checked" to checked,
            )
        val items = listOf(item("a", 0, true), item("b", 1, true), item("c", 1, true))
        val note = newNote(true).put("title", "Checks").put("items", JSONArray(items))
        a.db.save(note)
        a.sync()
        fun here() = a.db.notes().single { it.id == note.id }
        fun there() =
            JSONObject(a.request("GET", "/api/notes/" + note.id)).rows("items").joinToString("") {
                it.getString("text") + if (it.checked) "x" else ""
            }
        assertEquals("axbxcx", there())
        // Opening an item opens the one it lies under, but not the ones beside it.
        val next = here()
        Checklist(next.rows("items").toMutableList()).check(next.rows("items")[1].id, on = false)
        a.db.save(next)
        a.sync()
        assertEquals("abcx", there())
        discard(a, note.id)
    }

    @Test
    fun aListThatWasTextInTheMeantimeStillHasItsItems(): Unit = runBlocking {
        val a = login()
        for (writing in listOf(false, true)) {
            val note = newNote(true).put("title", "Turned " + UUID.randomUUID().toString().take(8))
            a.db.save(note)
            val draft = Draft(note)
            draft.save = a::save
            fun accept() = draft.accept(a.db.notes().single { it.id == note.id }, a::itemId)
            suspend fun sync() {
                a.sync()
                // Whoever writes on during a sync goes on with the note as it was.
                if (!writing) accept()
            }
            fun there() = JSONObject(a.request("GET", "/api/notes/${note.id}"))
            val lines = mutableListOf("one", "two")
            draft.append("one\ntwo")
            sync()
            // The server makes new items each time that the list comes back.
            repeat(3) {
                draft.convert()
                sync()
                assertEquals(lines.joinToString("\n"), there().plain())
                draft.step(back = true)
                sync()
                assertTrue("a sync takes no step away", draft.canUndo && draft.canRedo)
                lines += "$it"
                draft.append("$it")
                sync()
                assertEquals(lines, there().rows("items").map { item -> item.getString("text") })
            }
            accept()
            assertTrue(draft.canUndo)
            assertEquals(lines, draft.current.rows("items").map { it.getString("text") })
            discard(a, note.id)
        }
    }

    @Test
    fun aListThatBecomesTextTakesInWhatWasDoneToItElsewhere(): Unit = runBlocking {
        val a = login()
        for (elsewhere in listOf("items", "convert")) {
            val note = newNote(true).put("title", "Merged " + UUID.randomUUID().toString().take(8))
            val path = "/api/notes/${note.id}"
            a.db.save(note)
            val draft = Draft(note)
            draft.save = a::save
            draft.append("one\ntwo")
            a.sync()
            draft.accept(a.db.notes().single { it.id == note.id }, a::itemId)
            draft.convert()
            draft.append("mine")
            val body =
                if (elsewhere == "items") obj("text" to "theirs", "position" to "b0")
                else obj("to" to "text")
            a.request("POST", "$path/$elsewhere", body)
            a.sync()
            assertTrue(a.db.pending().none { it.local.id == note.id })
            val lines = JSONObject(a.request("GET", path)).plain().lines().filter { it != "" }
            val theirs = if (elsewhere == "items") listOf("theirs") else emptyList()
            assertEquals((listOf("one", "two", "mine") + theirs).sorted(), lines.sorted())
            discard(a, note.id)
        }
    }

    @Test
    fun whatIsSharedWithAnotherAccountReachesItsServer(): Unit = runBlocking {
        val other = login(1, fresh = true)
        val a = login(2, fresh = true)
        val note = newNote().put("title", "Shared " + UUID.randomUUID().toString().take(8))
        other.db.save(note)
        other.attach(note.id, picture(), "attachments", "image/png")
        other.deliver()
        val there = JSONObject(other.request("GET", "/api/notes/" + note.id))
        assertEquals(1, there.rows("attachments").size)
        assertTrue(a.db.notes().none { it.id == note.id })
        assertEquals("the one in use stays the same", a.key, Account.active(c))
        discard(other, note.id)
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

    /** Measured with the reference's app without a connection and its web page at the same time. */
    @Test
    fun whatChangesOnBothSidesComesTogether(): Unit = runBlocking {
        val a = login()
        val away = "2030-05-05T12:00:00.000Z"
        fun JSONObject.edit(line: Int, text: String) {
            rows("items")[line].put("text", text).put("html", "<p>$text</p>")
        }
        val body: JSONObject.() -> Unit = { put("bodyHtml", "one here\ntwo".plainBody()) }
        val first: JSONObject.() -> Unit = { edit(0, "one here") }
        val added: JSONObject.() -> Unit = { getJSONArray("items").put(entry("here")) }
        val list: JSONObject.() -> Unit = {
            put("type", "list").put("bodyHtml", "")
            put("items", JSONArray(listOf("one", "two").map(::entry)))
        }
        suspend fun check(
            expected: String?,
            lines: Boolean,
            here: JSONObject.() -> Unit,
            there: (String, List<String>) -> Unit,
        ) {
            val note = newNote(lines).put("title", "Both sides")
            note.put("reminder", obj("remindAt" to away, "timezone" to "UTC"))
            if (lines) note.list() else note.put("bodyHtml", "one\ntwo".plainBody())
            a.db.save(note)
            a.sync()
            val stored = a.db.notes().single { it.id == note.id }.cloneNote()
            val path = "/api/notes/" + note.id
            a.db.save(stored.apply(here))
            there(path, JSONObject(a.request("GET", path)).rows("items").map { it.id })
            a.sync()
            assertTrue("nothing waits for ever: $expected", a.db.pending().isEmpty())
            val end = a.db.notes().find { it.id == note.id }
            assertEquals(expected, end?.told())
            val server = runCatching { JSONObject(a.request("GET", path)) }.getOrNull()
            assertEquals(expected, server?.told())
            if (end == null) return
            if (end.isNull("trashedAt")) a.request("POST", "$path/trash")
            a.request("DELETE", path)
        }
        fun trash(path: String, items: List<String>) {
            a.request("POST", "$path/trash")
        }
        fun delete(path: String, items: List<String>) {
            trash(path, items)
            a.request("DELETE", path)
        }
        fun retype(path: String, items: List<String>) {
            a.request("PATCH", "$path/items/${items[0]}", obj("text" to "one there"))
        }
        fun remove(path: String, items: List<String>) {
            a.request("DELETE", "$path/items/${items[0]}")
        }
        fun convert(type: String): (String, List<String>) -> Unit = { path, _ ->
            a.request("POST", "$path/convert", obj("to" to type))
        }
        // Who goes on with a note brings it back from the trash, but not from beyond it.
        check("one here/two", false, body, ::trash)
        check("one/two mint", false, { put("color", "mint") }, ::trash)
        check("one/two trash", false, { put("reminder", JSONObject.NULL) }, ::trash)
        val both: JSONObject.() -> Unit = { apply(body).put("trashedAt", "${Instant.now()}") }
        check("one here/two trash", false, both, ::trash)
        check(null, false, body, ::delete)
        check("[]one here,[]two", true, first, ::trash)
        check(null, true, first, ::delete)
        // The items of a list.
        check("[]one here there,[]two", true, first, ::retype)
        check("[]one here,[]two", true, first, ::remove)
        check("[x]one,[]two", true, { rows("items")[0].put("checked", true) }, ::remove)
        check("[]two", true, { getJSONArray("items").remove(0) }, ::retype)
        check("[]two,[]here", true, added, ::remove)
        // Unlike there, what was written here is not lost when the list becomes a text elsewhere.
        check("one here/two", true, first, convert("text"))
        check("one/two/here", true, added, convert("text"))
        check("[]one,[]two", false, list, convert("list"))
    }

    private fun entry(text: String) =
        obj("id" to UUID.randomUUID().toString(), "text" to text, "checked" to false, "indent" to 0)

    /** The lines of the note, and what else there is to say of it. */
    private fun JSONObject.told(): String {
        val lines =
            if (isList)
                rows("items").joinToString(",") {
                    (if (it.optBoolean("checked")) "[x]" else "[]") + it.optString("text")
                }
            else plain().replace("\n", "/")
        val color = optString("color").takeIf { it != "default" }
        val trash = "trash".takeIf { !isNull("trashedAt") }
        return listOfNotNull(lines, color, trash).joinToString(" ")
    }

    /** The account in use, with every request going through [watch]. */
    private fun watched(watch: Interceptor): Account {
        val account = Account.restore(c)!!
        val field = Account::class.java.getDeclaredField("client").apply { isAccessible = true }
        val client = (field.get(account) as OkHttpClient).newBuilder()
        field.set(account, client.addInterceptor(watch).build())
        return account
    }

    @Test
    fun whatWasSentIsKnownAlsoIfTheAnswerGotLost(): Unit = runBlocking {
        val a = login()
        val note = newNote(true).put("title", "Lost answers")
        a.db.save(note.put("items", JSONArray(listOf("one", "two").map(::entry))))
        a.sync()
        val path = "/api/notes/" + note.id
        fun local() = a.db.notes().single { it.id == note.id }.cloneNote()
        /** Has [change] sent, which arrives, although this device never hears of it. */
        suspend fun lose(method: String, change: JSONObject.() -> Unit) {
            a.db.save(local().apply(change))
            val b = watched { chain ->
                val answer = chain.proceed(chain.request())
                if (chain.request().method == method) {
                    answer.close()
                    throw IOException("lost")
                }
                answer
            }
            assertThrows(IOException::class.java) { runBlocking { b.sync() } }
        }
        fun JSONObject.write(line: Int, text: String) {
            rows("items")[line].put("text", text).put("html", "<p>$text</p>")
        }
        // Whoever goes on writing has not written against somebody else.
        lose("PATCH") { write(0, "one helo") }
        a.db.save(local().apply { write(0, "one hello") })
        a.sync()
        assertEquals("[]one hello,[]two", local().told())
        lose("POST") { getJSONArray("items").put(entry("thre")) }
        a.db.save(
            local().apply {
                write(2, "three")
                put("items", JSONArray(rows("items").sortedBy { it.optString("text") }))
            }
        )
        a.sync()
        assertEquals("[]one hello,[]three,[]two", local().told())
        lose("PATCH") { put("title", "Lost anwsers") }
        a.db.save(local().put("title", "Lost answers"))
        a.sync()
        assertEquals("Lost answers", local().getString("title"))
        assertEquals(local().told(), JSONObject(a.request("GET", path)).told())
        // Somebody who came to the note that way can still be taken off it.
        val other = JSONObject(File(c.filesDir, "account1.json").readText()).getString("email")
        lose("POST") {
            getJSONArray("collaborators").put(obj("email" to other, "role" to "viewer"))
        }
        a.db.save(
            local().apply {
                val owner = rows("collaborators").filter { it.getString("role") == "owner" }
                put("collaborators", JSONArray(owner))
            }
        )
        a.sync()
        assertTrue(JSONObject(a.request("GET", path)).sharees().isEmpty())
        discard(a, note.id)
    }

    /** The server moves notes to the top by itself, but not against the word of this device. */
    @Test
    fun aNoteStaysWhereItWasPutHere(): Unit = runBlocking {
        val a = login()
        a.sync()
        fun local(id: String) = a.db.notes().single { it.id == id }
        fun there(id: String) =
            JSONObject(a.request("GET", "/api/notes/$id")).getString("position").also {
                assertEquals("known here as well", it, local(id).getString("position"))
            }
        val other = newNote().put("title", "Other").placeAbove(a.db.notes())
        val note = newNote().put("title", "Placed").placeAbove(a.db.notes() + other)
        a.db.save(other)
        a.db.save(note)
        // Another device was faster. The server tells the two apart.
        val elsewhere = JSONObject(a.request("POST", "/api/notes", obj("title" to "Elsewhere")))
        a.sync()
        val place = there(note.id)
        assertEquals(3, setOf(place, there(other.id), there(elsewhere.id)).size)
        assertTrue(place < there(other.id))

        suspend fun change(edit: JSONObject.() -> Unit) {
            val seen = local(note.id)
            a.save(seen.cloneNote().apply(edit), seen)
            a.sync()
        }
        a.request("PATCH", "/api/notes/${other.id}/state", obj("archived" to true))
        a.sync()
        val top = a.db.notes().top()
        assertTrue(top < there(other.id) && there(other.id) < place)
        change { put("archived", true).put("position", top) }
        assertEquals(top, there(note.id))
        change { put("archived", false).put("position", place) }
        assertEquals("undone", place, there(note.id))
        change { put("pinned", true) }
        assertEquals("pinned while it is open", place, there(note.id))
        change { put("pinned", false).put("trashedAt", "${Instant.now()}") }
        change { put("trashedAt", JSONObject.NULL) }
        assertEquals("back from the trash", place, there(note.id))
        for (id in listOf(note.id, other.id, elsewhere.id)) discard(a, id)
    }

    /**
     * Whoever has a note open goes on writing while the news of somebody else's changes comes in.
     */
    @Test
    fun whatIsWrittenAsNewsArrivesDoesNotTakeThemBack(): Unit = runBlocking {
        val a = login()
        val note = newNote(true).put("title", "News")
        a.db.save(note.put("items", JSONArray(listOf("one", "two").map(::entry))))
        a.sync()
        val path = "/api/notes/" + note.id
        fun local() = a.db.notes().single { it.id == note.id }.cloneNote()
        fun there() = JSONObject(a.request("GET", path))
        // Between the moment that the change is sent and the one that the answer is known.
        val item = there().rows("items")[0].id
        a.request("PATCH", path, obj("title" to "News there"))
        a.request("PATCH", "$path/items/$item", obj("text" to "one there"))
        a.request("PATCH", "$path/state", obj("color" to "mint"))
        fun JSONObject.write(line: Int, text: String) = apply {
            rows("items")[line].put("text", text).put("html", "<p>$text</p>")
        }
        a.db.save(local().write(1, "two here"))
        var typed = false
        with(
            watched { chain ->
                chain.proceed(chain.request()).also {
                    if (chain.request().method == "PATCH" && !typed) {
                        typed = true
                        a.db.save(local().write(1, "two here too"))
                    }
                }
            }
        ) {
            sync()
        }
        assertTrue(typed)
        a.sync()
        assertEquals("[]one there,[]two here too mint", there().told())
        assertEquals("News there", there().getString("title"))
        // Between the moment that it is known and the one that the screen shows it.
        a.request("PATCH", path, obj("title" to "News again"))
        a.request("PATCH", "$path/items/$item", obj("text" to "one again"))
        a.request("PATCH", "$path/state", obj("color" to "coral"))
        val shown = local().write(1, "two")
        a.db.save(shown)
        a.sync()
        a.save(shown.cloneNote().write(1, "two at last"), shown)
        a.sync()
        assertEquals("[]one again,[]two at last coral", there().told())
        assertEquals("News again", there().getString("title"))
        discard(a, note.id)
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
        a.db.save(mine()!!.cloneNote().put("title", "Last words"))
        trash(Instant.now().minusSeconds(11))
        a.sync()
        assertEquals(1, people())
        assertNull(mine())
        assertEquals("Last words", JSONObject(owner.request("GET", path)).getString("title"))
        // Deleting it for good leaves it as well, and is nothing to do to somebody else's note.
        // That goes on when the note has nothing more to take from whoever leaves it.
        owner.request("POST", "$path/collaborators", obj("email" to a.email))
        a.sync()
        val left = mine()!!.cloneNote().put("purge", true).put("title", "Not any more")
        owner.request("PATCH", "$path/collaborators/${a.user}", obj("role" to "viewer"))
        a.db.save(left.put("trashedAt", "${Instant.now().minusSeconds(11)}"))
        a.sync()
        assertEquals(1, people())
        assertNull(mine())
        // Once its owner deletes it, there is nothing left of it here.
        owner.request("POST", "$path/collaborators", obj("email" to a.email))
        a.sync()
        a.db.save(mine()!!.cloneNote().put("title", "Too late"))
        a.attach(note.id, picture(), "attachments", "image/png")
        owner.request("POST", "$path/trash")
        a.sync()
        assertNull(mine())
        assertTrue(a.db.pending().isEmpty() && a.db.uploads().isEmpty())
        owner.request("DELETE", path)
    }

    @Test
    fun peopleComeToANoteAndLeaveItWithoutAConnection(): Unit = runBlocking {
        val other = login(1, fresh = true).email
        val a = login(2, fresh = true)
        val note = newNote().put("title", "People")
        val path = "/api/notes/" + note.id
        fun here() = a.db.notes().single { it.id == note.id }
        fun JSONObject.roles() = sharees().mapValues { it.value.getString("role") }
        fun share(vararg people: Pair<String, String>) {
            val owner = here().rows("collaborators").filter { it.optString("role") == "owner" }
            val others = people.map { (email, role) -> obj("email" to email, "role" to role) }
            a.db.save(here().cloneNote().put("collaborators", JSONArray(owner + others)))
        }
        suspend fun sync(): Map<String, String> {
            a.sync()
            val there = JSONObject(a.request("GET", path))
            assertEquals(there.roles(), here().roles())
            return there.roles()
        }
        val nobody = "nobody@example.com"
        a.db.save(note)
        share(other to "collaborator", nobody to "viewer")
        assertEquals(mapOf(other to "collaborator"), sync())
        val refusal = here().rows(REFUSED).single()
        assertEquals(nobody, refusal.getString("email"))
        assertEquals("collaborator_not_registered", refusal.getString("reason"))
        // Whoever is taken off the note and put on it to look only is not to change it any more.
        share(other to "viewer")
        assertEquals(mapOf(other to "viewer"), sync())
        assertTrue(here().has(REFUSED))
        share(other to "viewer", nobody to "viewer")
        assertFalse("there is another chance", here().has(REFUSED))
        sync()
        assertTrue("which came to nothing", here().has(REFUSED))
        a.db.forgive(note.id)
        assertFalse(here().has(REFUSED))
        // Somebody else was faster at it.
        val user = here().sharees().getValue(other).getString("userId")
        a.request("DELETE", "$path/collaborators/$user")
        share()
        assertTrue(sync().isEmpty())
        discard(a, note.id)
    }

    private fun discard(a: Account, id: String) {
        a.request("POST", "/api/notes/$id/trash")
        a.request("DELETE", "/api/notes/$id")
    }
}
