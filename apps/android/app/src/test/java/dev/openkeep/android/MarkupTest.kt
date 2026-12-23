package dev.openkeep.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MarkupTest {
    @Test
    fun everyLineOfAPlainTextIsAParagraphWithoutMarkupOfItsOwn() {
        assertEquals("<p></p>", "".plainBody())
        assertEquals(
            "<p>Milk &amp; tea</p><p></p><p>&lt;b&gt;</p>",
            "Milk & tea\n\n<b>".plainBody(),
        )
        assertEquals("<p>a</p><p>b</p><p>c</p>", "a\r\nb\rc".plainBody())
    }

    @Test
    fun aTextIsNeverCutThroughAnEmoji() {
        assertEquals("ab", "ab".cut(2))
        assertEquals("ab", "abc".cut(2))
        assertEquals("a", "a😀".cut(2))
        assertEquals("a😀", "a😀b".cut(3))
        assertEquals("", "abc".cut(0))
    }

    @Test
    fun asMuchOfATextIsKeptAsANoteCanHold() {
        val plain = "x".repeat(BODY_MAX)
        assertEquals(plain, plain.fitting())
        assertEquals(plain, (plain + "y").fitting())
        // The markup has a limit too, which these reach long before the other one.
        for (text in listOf("\n".repeat(BODY_MAX), "&".repeat(BODY_MAX), "\"\n".repeat(BODY_MAX))) {
            val fitting = text.fitting()
            assertTrue(text.startsWith(fitting))
            assertTrue(fitting.plainBody().length in BODY_MARKUP_MAX - 100..BODY_MARKUP_MAX)
        }
        val uneven = "x".repeat(BODY_MAX / 2) + "\n".repeat(BODY_MAX)
        assertTrue(uneven.fitting().plainBody().length <= BODY_MARKUP_MAX)
    }

    /** What is left of a text once the words between the brackets are taken out of it. */
    private fun without(marked: String): String {
        val text = marked.replace("[", "").replace("]", "")
        val part = text.around(marked.indexOf('[') until marked.indexOf(']') - 1)
        return text.removeRange(part)
    }

    @Test
    fun wordsTakeASpaceAlongThatNothingNeedsAnyMore() {
        assertEquals("one three", without("one [two] three"))
        assertEquals("two three", without("[one] two three"))
        assertEquals("one\nthree", without("one\n[two] three"))
        assertEquals("one two ", without("one two [three]"))
        assertEquals("one two \nfour", without("one two [three]\nfour"))
        assertEquals("one, three", without("one [two], three"))
        assertEquals("one () three", without("one ([two]) three"))
        assertEquals("one three", without("one[ two] three"))
        assertEquals("one tthree", without("one t[wo ]three"))
    }

    @Test
    fun onlyAnAddressAndNothingElseHasASite() {
        fun host(text: String) =
            Shared("", text, emptyList(), emptyList(), null, null, null, null).host
        assertEquals("www.example.com", host("https://www.example.com/some/page?with=query"))
        assertNull(host("See https://www.example.com"))
        assertNull(host("Milk: two"))
        assertNull(host(""))
    }
}
