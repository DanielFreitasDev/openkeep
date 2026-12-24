package dev.openkeep.android

import android.app.Application
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.text.Html
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import java.io.File
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** What other apps share, handed out by the app's own provider here. */
class ShareTest {
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private val words = "Shared " + UUID.randomUUID().toString().take(6)

    private fun file(ending: String, bytes: ByteArray = ByteArray(8)): Uri {
        val shelf = File(context.cacheDir, "shared-images").apply { mkdirs() }
        val file = File.createTempFile("test-", ".$ending", shelf)
        return context.share(file.apply { writeBytes(bytes) })
    }

    private fun picture(): Uri {
        val bytes = java.io.ByteArrayOutputStream()
        val bitmap = Bitmap.createBitmap(60, 40, Bitmap.Config.ARGB_8888)
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
        return file("png", bytes.toByteArray())
    }

    private fun sent(vararg streams: Uri): Intent =
        if (streams.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, streams[0])
        else
            Intent(Intent.ACTION_SEND_MULTIPLE)
                .putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(*streams))

    private fun written(title: CharSequence, text: CharSequence) =
        Intent(Intent.ACTION_SEND)
            .putExtra(Intent.EXTRA_SUBJECT, title)
            .putExtra(Intent.EXTRA_TEXT, text)

    @Test
    fun wordsAreTakenWithoutTheirLooks() {
        val styled = Html.fromHtml("one <b>two</b><br>three", Html.FROM_HTML_MODE_LEGACY)
        context.shared(written("A title", styled)).run {
            assertEquals("A title", title)
            assertEquals("one two\nthree", text)
            assertNull(host)
            assertNull(objection)
        }
        assertEquals("one\ntwo\nthree", context.shared(written("", "one\r\ntwo\rthree")).text)
        assertEquals("notes.example", context.shared(written("", "https://notes.example/a")).host)
        val time = Instant.parse("2030-01-02T03:04:05Z")
        val timed = written("", "x").putExtra("android.intent.extra.TIME", time.toEpochMilli())
        assertEquals("$time", context.shared(timed).reminder?.getString("remindAt"))
    }

    @Test
    fun onlyWhatANoteCanHoldIsTaken() {
        val (one, sound, other) = listOf(picture(), file("wav"), file("txt"))
        context.shared(sent(one, sound)).run {
            assertEquals(listOf(one), pictures)
            assertEquals(listOf(1.5), ratios)
            assertEquals(sound, recording)
            assertNull(objection)
        }
        context.shared(sent(one, other)).run {
            assertEquals(listOf(one), pictures)
            assertEquals(R.string.share_some_unsupported, objection)
        }
        assertEquals(R.string.share_unsupported, context.shared(sent(other)).objection)
        // A path could lead to one of this app's own files.
        val path = File(context.filesDir, "a.png").toUri()
        context.shared(sent(path).setType("image/png")).run {
            assertTrue(pictures.isEmpty())
            assertEquals(R.string.share_unsupported, objection)
        }
        context.shared(sent(*Array(MEDIA_MAX + 1) { one })).run {
            assertEquals(MEDIA_MAX, pictures.size)
            assertEquals(R.string.ed_media_full, objection)
        }
        assertEquals(
            R.string.ed_note_full,
            context.shared(written("", "a".repeat(BODY_MAX + 1))).objection,
        )
        context.shared(written("a".repeat(TITLE_MAX + 1), "")).run {
            assertEquals(TITLE_MAX, title.length)
            assertEquals(R.string.ed_title_full, objection)
        }
    }

    /** A GIF that says it has so many pixels, and draws one of them. */
    private fun gif(width: Int, height: Int): ByteArray {
        fun Int.bytes() = byteArrayOf(toByte(), (this shr 8).toByte())
        val colors = byteArrayOf(-128, 0, 0, 0, 0, 0, -1, -1, -1)
        val frame = byteArrayOf(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x4c, 1, 0, 0x3b)
        return "GIF89a".toByteArray() + width.bytes() + height.bytes() + colors + frame
    }

    @Test
    fun picturesAreTakenUpToTheSizeThatTheReferenceTakes() {
        val copy = File.createTempFile("size", null, context.cacheDir)
        fun take(picture: ByteArray) = context.copyPicture(file("gif", picture), copy)
        fun refusal(picture: ByteArray) =
            assertThrows(PictureTooLarge::class.java) { take(picture) }.reason
        val mega = 1024 * 1024
        assertEquals("image/gif", take(gif(5120, 5119)))
        assertEquals(R.string.ed_too_many_pixels, refusal(gif(5120, 5120)))
        assertEquals("image/gif", take(gif(1, 1).copyOf(10 * mega - 1)))
        assertEquals(R.string.ed_too_large, refusal(gif(1, 1).copyOf(10 * mega)))
        copy.delete()
    }

    @Test
    fun aNoteIsMadeOfAllThatWasSharedOrNotAtAll(): Unit = runBlocking {
        val account = login()
        val sharing = Sharing(context.applicationContext as Application)
        suspend fun save(intent: Intent) =
            withContext(Dispatchers.Main) {
                sharing.read(intent)
                sharing.outcome.value = null
                sharing.save(sharing.content, account, newNote().put("title", words))
                sharing.outcome.filterNotNull().first()
            }
        fun notes() = account.db.notes().filter { it.optString("title") == words }
        val gone = picture()
        context.contentResolver.delete(gone, null, null)
        assertNull(save(sent(picture(), gone)).note)
        assertTrue(notes().isEmpty())
        val result = save(sent(picture(), file("wav"), picture()))
        assertNotNull(result.note)
        val kinds = notes().single().rows("attachments").map { it.optString("kind") }
        assertEquals(listOf("audio", "image", "image"), kinds.sorted())
        account.forget(notes().single())
    }

    @Test
    fun theFormStaysWhenTheDeviceIsTurnedAndSavesWhatItShows() {
        val account = login()
        // Somebody may have shared with another account on this device before.
        Account.prefs(context).edit(commit = true) { remove(Sharing.USUAL) }
        val intent = written(words, "to keep").setClass(context, ShareActivity::class.java)
        ActivityScenario.launch<ShareActivity>(intent).use { app ->
            see(By.text(words).clazz("android.widget.EditText")).text = "$words more"
            repeat(2) {
                app.recreate()
                see("$words more")
            }
            see(context.getString(R.string.save)).click()
            see(context.getString(R.string.share_saved))
        }
        val note = account.db.notes().single { it.optString("title") == "$words more" }
        assertEquals("<p>to keep</p>", note.optString("bodyHtml"))
        account.forget(note)
    }
}
