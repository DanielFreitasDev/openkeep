package dev.openkeep.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetsTest {
    @Test
    fun aChoiceSaysWhetherItIsAboutSeveralNotes() {
        assertTrue(WidgetChoice("me", WidgetChoice.ALL).several)
        assertTrue(WidgetChoice("me", WidgetChoice.PINNED).several)
        assertNull(WidgetChoice("me", WidgetChoice.PINNED).label)
        WidgetChoice.ofLabel("me", "abc").run {
            assertTrue(several)
            assertEquals("abc", label)
        }
        assertFalse(WidgetChoice("me").several)
    }

    @Test
    fun aNoteChosenInAnOlderVersionIsStillTheOne() {
        assertEquals(WidgetChoice("me", "note"), WidgetChoice.parse("me/note"))
        assertFalse(WidgetChoice.parse("me/note").several)
    }
}
