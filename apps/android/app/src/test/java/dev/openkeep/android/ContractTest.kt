package dev.openkeep.android

import org.junit.Assert.*
import org.junit.Test

class ContractTest {
    @Test
    fun hashesMatchWebUtf16() {
        assertEquals("811c9dc501000193", contentHash(""))
        assertEquals("ef6fa4c2b699f856", contentHash("Milk"))
        assertEquals("d31cf2ec3b14d740", contentHash("🥬 café"))
    }

    @Test
    fun neverPatchUntouchedFields() {
        val before = newNote().put("title", "Milk")
        val patch = contentPatch(before, before.cloneNote().put("title", "Tea"))
        assertFalse(patch.has("bodyHtml"))
        assertEquals("Milk", patch.getJSONObject("baseText").getString("title"))
        assertEquals("ef6fa4c2b699f856", patch.getJSONObject("base").getString("title"))
        assertEquals(0, contentPatch(before, before.cloneNote()).length())
    }

    @Test
    fun serverUrlMustBeAnOrigin() {
        assertEquals("https://example.org", origin("https://EXAMPLE.org/"))
        assertEquals("http://127.0.0.1:18760", origin("http://127.0.0.1:18760"))
        for (bad in
            listOf(
                "http://example.org",
                "https://x@example.org",
                "https://example.org/subdir",
                "https://example.org?q=x",
            )) assertThrows(IllegalArgumentException::class.java) { origin(bad) }
    }
}
