package dev.openkeep.android

import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.ContextThemeWrapper
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity.RESULT_CANCELED
import androidx.appcompat.app.AppCompatActivity.RESULT_OK
import androidx.core.net.toUri
import androidx.core.view.children
import androidx.core.view.isVisible
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The widgets, on a home screen of the tests' own. */
class WidgetTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val manager = AppWidgetManager.getInstance(context)
    private val host = AppWidgetHost(context, 1)
    private val tag = UUID.randomUUID().toString().take(6)
    private val made = mutableListOf<JSONObject>()

    @Before
    fun allow() {
        // Only the device's home screen may do so by itself.
        device.executeShellCommand("appwidget grantbind --package ${context.packageName} --user 0")
        host.startListening()
    }

    @After
    fun remove() {
        host.stopListening()
        host.deleteHost()
        device.executeShellCommand("appwidget revokebind --package ${context.packageName} --user 0")
        // To the server they are the account's own, whatever a test has made of them here.
        if (made.isNotEmpty()) login().run { made.forEach { forget(it.put("role", "owner")) } }
    }

    private fun bind(kind: Class<out Widget>, choice: WidgetChoice? = null): Int {
        val id = host.allocateAppWidgetId()
        choice?.save(context, id)
        assertTrue(manager.bindAppWidgetIdIfAllowed(id, ComponentName(context, kind)))
        return id
    }

    private fun Shown.place(id: Int, width: Int, height: Int) =
        scenario.onActivity {
            val view = host.createView(it, id, manager.getAppWidgetInfo(id))
            val size = SizeF(width.toFloat(), height.toFloat())
            if (Build.VERSION.SDK_INT >= 31) view.updateAppWidgetSize(Bundle(), listOf(size))
            else
                @Suppress("DEPRECATION")
                view.updateAppWidgetSize(null, width, height, width, height)
            val place = FrameLayout.LayoutParams(it.pixels(size.width), it.pixels(size.height))
            // The bar at the top of the screen is over the activity.
            place.topMargin = it.pixels(80f)
            it.setContentView(FrameLayout(it).apply { addView(view, place) })
        }

    private fun Account.keep(note: JSONObject) =
        note.also {
            made += it
            db.save(it)
        }

    private fun Account.read(note: JSONObject) = db.notes().first { it.id == note.id }

    private fun item(text: String, checked: Boolean = false) =
        obj("id" to "$tag $text", "text" to text, "checked" to checked)

    private fun list(vararg items: JSONObject) =
        newNote(list = true).put("title", "List $tag").put("items", JSONArray(items.toList()))

    private fun words(id: Int) = context.getString(id)

    /** The texts in each row of a widget, as the home screen gets them. */
    private fun rows(id: Int): List<List<String>> {
        val rows = WidgetRows(context, id)
        rows.onDataSetChanged()
        val views = List(rows.count) { checkNotNull(rows.getViewAt(it)) }
        // They take the room around them from the theme of the list they are in.
        val list = ContextThemeWrapper(context, R.style.WidgetTheme)
        lateinit var texts: List<List<String>>
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            texts = views.map { it.apply(list, FrameLayout(list)).texts() }
        }
        return texts
    }

    private fun View.texts(): List<String> =
        when {
            !isVisible -> emptyList()
            this is TextView -> listOf("$text").filter { it.isNotEmpty() }
            this is ViewGroup -> children.flatMap { it.texts() }.toList()
            else -> emptyList()
        }

    private fun checked(count: Int) =
        context.resources.getQuantityString(R.plurals.widget_checked, count, count)

    @Test
    fun anItemIsCheckedInTheWidgetOfItsNote() {
        val account = login()
        val note = account.keep(list(item("bread"), item("milk"), item("tea", checked = true)))
        val id = bind(NoteWidget::class.java, WidgetChoice(account.key, note.id))
        Shown().use {
            it.place(id, 330, 400)
            see("List $tag")
            see(checked(1))
            see(By.desc("milk")).click()
            see(checked(2))
            val done = account.read(note).rows("items").filter { it.checked }
            assertEquals(setOf("milk", "tea"), done.map { it.optString("text") }.toSet())
            see(checked(2)).click()
            miss("milk")
            see("bread")
        }
    }

    @Test
    fun aNoteThatIsOnlyReadIsNotCheckedInTheWidget() {
        val account = login()
        val note = account.keep(list(item("bread")).put("role", "viewer"))
        val id = bind(NoteWidget::class.java, WidgetChoice(account.key, note.id))
        Shown().use {
            it.place(id, 330, 400)
            see(By.desc("bread")).click()
            // What comes later in the same queue shows that the touch has been dealt with.
            account.db.save(account.read(note).put("title", "Renamed $tag"))
            account.announce()
            see("Renamed $tag")
            assertFalse(account.read(note).rows("items").single().checked)
        }
    }

    @Test
    fun aWidgetShowsTheNotesOfItsLabelAndPutsNewOnesThere() {
        val account = login()
        val label = account.db.createLabel("Label $tag").id
        val inside = newNote().put("title", "Inside $tag").put("labelIds", JSONArray().put(label))
        account.keep(inside)
        account.keep(newNote().put("title", "Outside $tag"))
        val id = bind(NotesWidget::class.java, WidgetChoice.ofLabel(account.key, label))
        Shown().use {
            it.place(id, 330, 400)
            see("Inside $tag")
            miss("Outside $tag")
            see(By.desc(words(R.string.widget_add))).click()
            see(words(R.string.widget_add_text)).click()
            write(By.res(context.packageName, "editor_title"), "New $tag")
            val new =
                soon("the new note is kept") {
                    account.db.notes().find { it.optString("title") == "New $tag" }
                }
            made += new
            assertEquals(label, new.getJSONArray("labelIds").getString(0))
        }
        account.db.deleteLabel(label)
    }

    @Test
    fun aWidgetShowsTheFirstNotesOfManyAndTheFirstItemsOfAList() {
        val account = login()
        val label = account.db.createLabel("Label $tag").id
        fun labeled(note: JSONObject, position: String) =
            account.keep(note.put("labelIds", JSONArray().put(label)).put("position", position))
        val open = List(12) { item("open $it") }
        val done = List(2) { item("done $it", checked = true) }
        labeled(list(*(open + done).toTypedArray()), "a00")
        for (i in 10 until 35) labeled(newNote().put("title", "Note $i"), "a$i")
        val rows = rows(bind(NotesWidget::class.java, WidgetChoice.ofLabel(account.key, label)))
        assertEquals(26, rows.size)
        val more = context.resources.getQuantityString(R.plurals.widget_more_checked, 2, 2)
        assertEquals(
            listOf("List $tag") + List(10) { "open $it" } + listOf("…", more),
            rows.first(),
        )
        assertEquals(List(24) { listOf("Note ${10 + it}") }, rows.subList(1, 25))
        assertEquals(listOf(words(R.string.widget_more)), rows.last())
        account.db.deleteLabel(label)
    }

    @Test
    fun aWidgetThatWasNeverSetUpShowsTheNotesOfTheAccountInUse() {
        val account = login()
        account.keep(newNote().put("title", "Pinned $tag").put("pinned", true))
        val id = bind(NotesWidget::class.java)
        Shown().use {
            it.place(id, 330, 400)
            see("Pinned $tag")
            val choice = WidgetChoice(account.key, WidgetChoice.ALL)
            assertEquals(choice, WidgetChoice.of(context, id))
        }
    }

    @Test
    fun aWidgetOffersAsManyKindsOfNotesAsItHasRoomFor() {
        val id = bind(QuickWidget::class.java, WidgetChoice(login().key))
        val kinds =
            listOf(
                R.string.widget_new_text,
                R.string.widget_new_list,
                R.string.widget_new_audio,
                R.string.widget_new_drawing,
            )
        Shown().use {
            it.place(id, 330, 60)
            for (kind in kinds + R.string.widget_new_photo) see(By.desc(words(kind)))
            // Of this the system leaves 8 dp free on either side, and 12 on a tablet.
            it.place(id, 280, 60)
            miss(By.desc(words(R.string.widget_new_photo)))
            for (kind in kinds) see(By.desc(words(kind)))
            it.place(id, 200, 60)
            see(By.desc(words(R.string.widget_add)))
            miss(By.desc(words(R.string.widget_new_text)))
        }
    }

    private fun setUp(id: Int) =
        ActivityScenario.launchActivityForResult<WidgetSetup>(
            Intent(context, WidgetSetup::class.java)
                .setData("openkeep://widget/$id".toUri())
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
        )

    @Test
    fun settingUpAWidgetKeepsWhatWasChosen() {
        val account = login()
        val note = account.keep(newNote().put("title", "Chosen $tag"))
        val id = bind(NoteWidget::class.java)
        setUp(id).use {
            // There may be other accounts on the device, which are asked for first.
            soon("the notes are there") {
                device.findObject(By.descContains("Chosen $tag"))
                    ?: null.also { device.findObject(By.textStartsWith(account.email))?.click() }
            }
            it.recreate()
            see(By.descContains("Chosen $tag")).click()
            assertEquals(RESULT_OK, it.result.resultCode)
        }
        assertEquals(WidgetChoice(account.key, note.id), WidgetChoice.of(context, id))
    }

    @Test
    fun theSetupHidesWhatIsUnderIt() {
        login()
        setUp(bind(QuickWidget::class.java)).use { setup ->
            setup.onActivity { assertNotNull(it.window.decorView.background) }
        }
    }

    @Test
    fun leavingTheSetupKeepsNothing() {
        login()
        val id = bind(NoteWidget::class.java)
        setUp(id).use {
            see(words(R.string.cancel)).click()
            assertEquals(RESULT_CANCELED, it.result.resultCode)
        }
        assertNull(WidgetChoice.of(context, id))
    }
}
