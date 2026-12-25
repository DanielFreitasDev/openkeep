package dev.openkeep.android

import android.app.ActivityManager
import android.app.SearchManager
import android.content.Intent
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import java.util.UUID
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Test

/** What other apps can ask of this one. */
class RequestTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val words = "Asked " + UUID.randomUUID().toString().take(8)
    private val google = "com.google.android.gms.actions"

    private fun request(action: String, vararg extras: Pair<String, String>) =
        Intent(action).apply { for ((name, text) in extras) putExtra(name, text) }

    /** Has the system find who answers to that, as it does for other apps. */
    private fun ask(request: Intent) =
        context.startActivity(
            request.setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )

    @After
    fun leave() {
        val tasks = context.getSystemService(ActivityManager::class.java).appTasks
        tasks.forEach { it.finishAndRemoveTask() }
    }

    @Test
    fun aNoteOrAListIsBegunForWhoeverAsksForOne() {
        val account = login()
        val old = account.db.notes().map { it.id }.toSet()
        ask(request("$google.CREATE_NOTE").setType("*/*"))
        see(context.getString(R.string.ed_note))
        leave()
        ask(request("$google.CREATE_ITEM_LIST"))
        see(context.getString(R.string.ed_item))
        leave()
        account.db.notes().filter { it.id !in old }.forEach(account::forget)
    }

    @Test
    fun noNoteIsMadeOfWordsFromElsewhereWithoutAsking() {
        val account = login()
        ask(request("$google.CREATE_NOTE", Intent.EXTRA_TEXT to words).setType("text/plain"))
        see(words)
        see(context.getString(R.string.save))
        device.pressBack()
        miss(words)
        assertEquals(0, account.db.notes().count { words in it.toString() })
    }

    @Test
    fun wordsAreFoundUnderAllOfTheirNames() {
        fun taken(vararg extras: Pair<String, String>) =
            context.shared(context.answer(request("$google.CREATE_NOTE", *extras)))
        for ((name, text) in
            listOf(
                Intent.EXTRA_SUBJECT to Intent.EXTRA_TEXT,
                Intent.EXTRA_TITLE to Intent.EXTRA_TEXT,
                "$google.extra.NAME" to "$google.extra.TEXT",
            )) {
            assertEquals("A title", taken(name to "A title").title)
            assertEquals("", taken(name to "A title").text)
            assertEquals("A text", taken(name to " ", text to "A text").text)
        }
    }

    @Test
    fun aSearchFromElsewhereEndsWhereItCameFrom() {
        val account = login()
        val note = newNote().put("title", words)
        account.db.save(note)
        val request = request(Intent.ACTION_SEARCH, SearchManager.QUERY to words)
        ActivityScenario.launch<MainActivity>(context.answer(request)).use { app ->
            see(By.descContains("$words. "))
            see(By.res(context.packageName, "board_query").text(words))
            app.keyboard(on = true)
            device.pressBack()
            app.keyboard(on = false)
            device.pressBack()
            soon("the app is gone") { Unit.takeIf { app.state == Lifecycle.State.DESTROYED } }
        }
        account.forget(note)
    }
}
