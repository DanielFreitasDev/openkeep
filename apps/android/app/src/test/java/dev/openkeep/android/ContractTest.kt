package dev.openkeep.android

import org.json.JSONArray
import org.json.JSONObject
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
    fun nativeAuthorizationUsesPkceS256() {
        assertEquals(
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
        )
    }

    @Test
    fun serverUrlMustBeAnOrigin() {
        assertEquals("https://example.org", origin("https://EXAMPLE.org/"))
        assertEquals("http://127.0.0.1:18760", origin("http://127.0.0.1:18760"))
        assertEquals("https://example.org:8443", origin(" example.ORG:8443/ "))
        assertEquals("https://example.org", origin("example.org"))
        for (bad in
            listOf(
                "",
                "/path",
                "https:///example.org",
                "example.org/..",
                "https://example.org:abc",
                "https://example.org:",
                "https://example.org/#foo",
                "https://@example.org",
                "https://example.org\\alias",
                "http://example.org",
                "https://x@example.org",
                "https://example.org/subdir",
                "https://example.org?q=x",
            )) assertThrows(IllegalArgumentException::class.java) { origin(bad) }
    }

    @Test
    fun onlyNotesWithNothingInThemAreBlank() {
        assertTrue(newNote().isBlankNote())
        assertTrue(newNote(true).isBlankNote())
        assertTrue(
            newNote().put("title", "  ").put("bodyHtml", "<p>&nbsp;</p><p><br></p>").isBlankNote()
        )
        val row = JSONArray().put(JSONObject().put("text", " "))
        assertTrue(newNote(true).put("items", row).isBlankNote())
        assertFalse(newNote().put("title", "a").isBlankNote())
        assertFalse(newNote().put("bodyHtml", "<p>a</p>").isBlankNote())
        assertFalse(
            newNote(true).put("items", JSONArray().put(JSONObject().put("text", "a"))).isBlankNote()
        )
        assertFalse(newNote().put("attachments", JSONArray().put(JSONObject())).isBlankNote())
        assertFalse(newNote().put("labelIds", JSONArray().put("1")).isBlankNote())
        assertFalse(newNote().put("reminder", JSONObject()).isBlankNote())
        assertFalse("its text is only on the server", newNote().put("locked", true).isBlankNote())
    }
}
