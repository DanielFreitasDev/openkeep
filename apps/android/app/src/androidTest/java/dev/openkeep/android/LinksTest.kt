package dev.openkeep.android

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The cards for the links in an open note, which say where they lead without a server. */
class LinksTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val account = Account.temporary(context, "http://127.0.0.1:1")
    private val shown = Shown()

    private fun open(links: Int, role: String = "owner") {
        val text = (1..links).joinToString("") { "<p>https://notes.example/$it</p>" }
        val note = newNote().put("bodyHtml", text).put("role", role)
        val cards = LinkCards(account, note.id)
        shown.content {
            val look = boardContext()
            val scope = rememberCoroutineScope()
            val view = remember {
                val media = EditorMedia(account, scope, note.id)
                EditorView(look, Draft(note), media, cards, Notices(), Unheard)
            }
            AndroidView({ view.root }, Modifier.fillMaxSize())
            LaunchedEffect(Unit) { cards.read(text) }
            val page = EditorPage(links = cards.shown)
            SideEffect { view.show(page) }
        }
    }

    @After
    fun close() {
        shown.close()
        account.db.delete()
        context.deleteSharedPreferences(account.key)
    }

    private fun words(id: Int) = context.getString(id)

    private fun card(link: Int) =
        By.desc("${words(R.string.link_card)}: ${page(link)}; ${page(link)}")

    private fun page(link: Int) = "https://notes.example/$link"

    /** Swipes the card of a link to the left, away from the edge where that means Back. */
    private fun swipe(link: Int) {
        val room = see(card(link)).visibleBounds
        val from = room.left + room.width() * 3 / 4
        device.swipe(from, room.centerY(), room.left, room.centerY(), 40)
    }

    /** Scrolls down to what a small screen has no room for at once. */
    private fun reach(what: BySelector) =
        soon("$what is further down") {
            device.findObject(what)
                ?: null.also {
                    val middle = device.displayWidth / 2
                    device.swipe(middle, device.displayHeight / 2, middle, 0, 40)
                }
        }

    @Test
    fun threeShowUntilTheOthersAreAskedFor() {
        open(links = 5)
        see(card(3))
        val more = reach(By.text(context.getString(R.string.link_more, 2)))
        assertFalse(device.hasObject(card(4)))
        more.click()
        reach(card(4))
        reach(By.text(words(R.string.link_less)))
    }

    @Test
    fun aSwipeTakesOneAwayUntilThatIsUndone() {
        open(links = 2)
        see(card(2))
        swipe(1)
        miss(card(1))
        see(words(R.string.link_removed))
        assertTrue(device.hasObject(card(2)))
        see(words(R.string.ed_undo)).click()
        see(card(1))
    }

    @Test
    fun whoMayOnlyReadCannotTakeThemAway() {
        open(links = 1, role = "viewer")
        swipe(1)
        soon("the card is back in its place") {
            device.findObject(card(1))?.takeIf { it.visibleBounds.left > 0 }
        }
        assertFalse(device.hasObject(By.text(words(R.string.link_removed))))
    }
}
