package dev.openkeep.android

import android.app.NotificationManager
import android.service.notification.StatusBarNotification
import androidx.core.content.edit
import androidx.test.platform.app.InstrumentationRegistry
import java.time.Instant
import java.util.UUID
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Reminders that go off for two accounts, of which only one is in use. */
class AlarmTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val notices = context.getSystemService(NotificationManager::class.java)
    private val name = "Bell " + UUID.randomUUID().toString().take(8)
    private lateinit var accounts: List<Account>
    private lateinit var ids: List<String>

    @Before
    fun setTwo() {
        accounts = listOf(login(1), login(2))
        // The way a version leaves it that did not know since when it has had an account.
        accounts[0].memory.edit(commit = true) { remove("since") }
        val time = Instant.now().plusSeconds(3)
        ids =
            accounts.map { account ->
                val note = newNote().put("title", name)
                note.put("reminder", obj("remindAt" to "$time", "timezone" to "UTC"))
                account.db.save(note)
                note.id
            }
        Alarms.check(context)
        assertTrue("not before its time", told().isEmpty())
        soon("both have gone off") { told().takeIf { it.size == 2 } }
    }

    @After
    fun forget() {
        accounts.zip(ids).forEach { (account, id) ->
            val note = account.db.notes().find { it.id == id } ?: return@forEach
            account.forget(note)
        }
        Alarms.check(context)
        silence()
    }

    /** The system takes notifications away in its own time. */
    private fun silence() {
        soon("none of them is left") { told().isEmpty().takeIf { it } }
    }

    private fun told(): List<StatusBarNotification> =
        notices.activeNotifications.filter {
            it.notification.extras.getString("android.title")?.startsWith(name) == true
        }

    private fun of(account: Account) = told().find { it.tag.startsWith(account.key) }

    @Test
    fun eachIsToldUntilItIsSeen() {
        val (other, used) = accounts
        assertEquals(used.key, Account.active(context))
        assertEquals(other.email, of(other)!!.notification.extras.getString("android.subText"))
        // What a swipe does.
        val seen = of(other)!!.also { notices.cancel(it.tag, it.id) }
        seen.notification.deleteIntent.send()
        soon("somebody has seen it") {
            other.memory.getStringSet("dismissed", null)?.takeIf { ids[0] in it }
        }
        val unseen = of(used)!!.tag
        notices.cancelAll()
        silence()
        Alarms.check(context, restart = true)
        val again = soon("the other one is told again") { told().ifEmpty { null } }
        assertEquals(listOf(unseen), again.map { it.tag })
        val heard = mutableListOf<String>()
        Alarms.dismissed(other) { heard += it }
        assertTrue(ids[0] in heard)
        assertTrue(other.memory.getStringSet("dismissed", null)!!.isEmpty())
    }

    @Test
    fun itCanBeCompletedRightThere() {
        val (other, used) = accounts
        val done = of(other)!!.notification.actions[0]
        assertEquals(context.getString(R.string.mark_completed), done.title)
        done.actionIntent.send()
        soon("only the other is left") { told().takeIf { it.size == 1 } }
        fun reminder(account: Account, id: String) =
            account.db.notes().single { it.id == id }.reminder()!!
        assertTrue(reminder(other, ids[0]).isComplete())
        assertFalse(reminder(used, ids[1]).isComplete())
    }
}
