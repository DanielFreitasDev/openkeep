package dev.openkeep.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FindTest {
    @Test
    fun quotesMayBeStraightOrCurvedAndSignsMeanThemselves() {
        assertTrue(sought("don't").containsMatchIn("I DON’T know"))
        assertTrue(sought("\"so\"").containsMatchIn("“So”"))
        assertTrue(sought("wait…").containsMatchIn("Wait..."))
        assertTrue(sought("(a.b)*").containsMatchIn("x(a.b)*"))
        assertFalse(sought("a.b").containsMatchIn("axb"))
    }

    @Test
    fun thePlacesAreCountedTextByText() {
        val texts = listOf("body" to "tea, Tea", "1" to "milk", "2" to "green tea")
        val spots = sought("tea").spots(texts)
        assertEquals(listOf(Spot("body", 0), Spot("body", 1), Spot("2", 0)), spots)
        assertTrue(sought("coffee").spots(texts).isEmpty())
    }

    @Test
    fun thePlaceAtHandStaysAsLongAsItsTextHasIt() {
        val spots = listOf(Spot("body", 0), Spot("1", 0), Spot("1", 1))
        assertEquals(Spot("1", 1), spots.closest(Spot("1", 1)))
        assertEquals("the last one before it", Spot("1", 1), spots.closest(Spot("1", 4)))
        assertEquals("its text has none", Spot("body", 0), spots.closest(Spot("2", 0)))
        assertEquals(Spot("body", 0), spots.closest(null))
        assertNull(emptyList<Spot>().closest(Spot("1", 1)))
    }
}
