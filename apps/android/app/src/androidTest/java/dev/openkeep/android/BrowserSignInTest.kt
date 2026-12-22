package dev.openkeep.android

import android.net.Uri
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class BrowserSignInTest {
    private val c = InstrumentationRegistry.getInstrumentation().targetContext
    private val url = "http://127.0.0.1:18760"

    @Test
    fun browserCallbackAndCredentialSignInOpenTheSamePrivateCache() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("lab") == "true")
        val server = discover(url)
        assertTrue(server.browser)
        val data = JSONObject(File(c.filesDir, "account2.json").readText())
        val a = Account.signIn(c, url, data.getString("email"), data.getString("password"))
        val key = "session-${a.key}"
        val prefs = Account.prefs(c)
        fun session() = JSONObject(Vault.open(requireNotNull(prefs.getString(key, null))))
        val cookies = session().getJSONObject("cookies")
        val jar =
            cookies.keys().asSequence().joinToString("; ") {
                cookies.getString(it).substringBefore(';')
            }
        val auth = requireNotNull(beginBrowserLogin(c, server).data)
        val client = OkHttpClient.Builder().followRedirects(false).build()
        val request = Request.Builder().url(auth.toString()).header("Cookie", jar).build()
        val consent =
            client.newCall(request).execute().use {
                assertEquals(302, it.code)
                Uri.parse(requireNotNull(it.header("Location")))
            }
        assertEquals("/oauth/consent", consent.path)
        val result =
            JSONObject(
                a.request(
                    "POST",
                    "/api/auth/oauth2/consent",
                    obj("accept" to true, "oauth_query" to consent.encodedQuery),
                )
            )
        val uri = Uri.parse(result.getString("url"))
        assertThrows(IllegalArgumentException::class.java) {
            finishBrowserLogin(
                c,
                uri.buildUpon().clearQuery().appendQueryParameter("state", "wrong").build(),
            )
        }
        val connected = finishBrowserLogin(c, uri)
        assertEquals(a.key, connected.key)
        assertEquals(a.email, connected.email)
        assertTrue(connected.usesBrowser)
        assertThrows(IllegalArgumentException::class.java) { finishBrowserLogin(c, uri) }
        // Expire only the local clock hint. Both readers must use the same rotated grant.
        val saved = session()
        saved.getJSONObject("grant").put("until", 0L)
        check(prefs.edit().putString(key, Vault.seal(saved.toString())).commit())
        val restored = Account.restore(c)!!
        JSONArray(connected.request("GET", "/api/labels"))
        JSONArray(restored.request("GET", "/api/notes?view=active"))
        assertTrue(session().getJSONObject("grant").getLong("until") > System.currentTimeMillis())
        a.logout()
        assertEquals(a.key, Account.active(c))
        val other = JSONObject(File(c.filesDir, "account1.json").readText())
        val b = Account.signIn(c, url, other.getString("email"), other.getString("password"))
        assertNotEquals(a.key, b.key)
        assertTrue(Account.saved(c).map { it.key }.containsAll(listOf(a.key, b.key)))
        assertEquals(a.key, Account.select(c, a.key).key)
        assertEquals(a.key, Account.restore(c)!!.key)
        Account.select(c, b.key)
        connected.signOut()
        assertEquals(b.key, Account.active(c))
        assertFalse(prefs.contains(key))
    }
}
