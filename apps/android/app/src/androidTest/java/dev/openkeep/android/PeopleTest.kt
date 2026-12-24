package dev.openkeep.android

import android.os.Bundle
import android.widget.AutoCompleteTextView
import androidx.annotation.StringRes
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The people on a note: the screen by itself, and without a server. */
class PeopleTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val account = Account.temporary(context, "http://127.0.0.1:1")
    private val shown = Shown()
    private val field = By.res(context.packageName, "collab_who")

    /** Takes somebody off the note. The keyboard has a key of the same name. */
    private val cross = By.pkg(context.packageName).desc(context.getString(R.string.delete))

    private lateinit var screen: PeopleScreen
    private var asked: PeopleQuestion? = null
    private var saved: List<String>? = null
    private var closed = false

    private val events =
        object : PeopleEvents {
            override fun close() {
                closed = true
            }

            override fun ask(question: PeopleQuestion) {
                asked = question
            }

            override fun save(people: List<JSONObject>, leaving: Boolean) {
                saved = people.drop(1).map { it.getString("email") + " " + it.getString("role") }
            }

            override fun forget() = Unit

            override fun turnOn() = Unit
        }

    private fun note(vararg people: String): JSONObject {
        val others =
            people.map {
                val email = it.lowercase().replace(' ', '.') + "@example.com"
                obj("userId" to it, "name" to it, "email" to email, "role" to "collaborator")
            }
        val owner = obj("userId" to account.user, "email" to account.email, "role" to "owner")
        return newNote()
            .put("role", "owner")
            .put("collaborators", JSONArray(listOf(owner) + others))
    }

    /** Shows who is on a note with Ana, in an account that shares another one with Bruno. */
    private fun open(memory: Bundle) {
        val note = note("Ana Souza")
        shown.view { look ->
            screen = PeopleScreen(look, account, memory, listOf(note, note("Bruno Lima")), events)
            screen.show(note)
            screen.root
        }
    }

    private fun words(@StringRes id: Int) = context.getString(id)

    private fun save() = see(words(R.string.save)).click()

    private fun <T : Any> answer(what: String, look: () -> T?): T = soon(what, look)

    @After
    fun close() {
        shown.close()
        account.db.delete()
        context.deleteSharedPreferences(account.key)
    }

    @Test
    fun peopleAreNamedByAnAddressOrTheBeginningOfTheirName() {
        open(PeopleScreen.start(newNote()))
        write(field, "carla@example.com, dora@example.com;")
        see("dora@example.com")
        write(field, "lim")
        soon("somebody is on offer") {
            var offers = false
            shown.scenario.onActivity {
                val who: AutoCompleteTextView = screen.root.findViewById(R.id.collab_who)
                offers = who.isPopupShowing
            }
            offers.takeIf { it }
        }
        device.pressEnter()
        save()
        val people = answer("they are on the note") { saved }
        assertEquals(
            listOf("ana.souza", "carla", "dora", "bruno.lima").map {
                "$it@example.com collaborator"
            },
            people,
        )
        assertNull(asked)
    }

    @Test
    fun whatIsNoAddressIsLeftOutOnlyAfterAsking() {
        open(PeopleScreen.start(newNote()))
        write(field, "carla")
        save()
        assertEquals(PeopleQuestion.Invalid, answer("it asks") { asked })
        see(words(R.string.collab_invalid))
        shown.scenario.onActivity {
            assertEquals(listOf("carla"), screen.invalid())
            screen.dropInvalid()
            screen.save()
        }
        assertTrue("nothing is left to save", closed)
        assertNull(saved)
    }

    @Test
    fun whoeverIsPutBackHasNeverLeftUnlessItIsInAnotherRole() {
        fun replace() {
            see(cross).click()
            miss("ana.souza@example.com")
            write(field, "Ana.Souza@example.com,")
            see(cross)
            save()
        }
        open(PeopleScreen.start(newNote()))
        replace()
        answer("there is nothing to save") { closed.takeIf { it } }
        assertNull(saved)
        open(PeopleScreen.start(newNote(), view = true))
        replace()
        assertEquals(
            listOf("Ana.Souza@example.com viewer"),
            answer("the new role counts") { saved },
        )
    }

    @Test
    fun turningTheDeviceLosesNothing() {
        val memory = PeopleScreen.start(newNote())
        open(memory)
        see(cross).click()
        miss("ana.souza@example.com")
        write(field, "carla@example.com, do")
        see("carla@example.com")
        open(memory)
        see("carla@example.com")
        assertEquals("do", see(field).text)
        assertTrue(!device.hasObject(By.text("ana.souza@example.com")))
        see(By.desc(words(R.string.cancel))).click()
        assertEquals(PeopleQuestion.Discard, answer("it asks") { asked })
    }
}
