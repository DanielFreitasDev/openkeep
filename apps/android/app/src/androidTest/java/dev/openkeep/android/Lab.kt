package dev.openkeep.android

import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.WorkManager
import java.io.File
import java.time.Instant
import org.json.JSONObject
import org.junit.Assume.assumeTrue

/**
 * Signs in to the lab's server with one of its two accounts, or goes on with the session there is
 * unless a [fresh] one is asked for. Tests that need the lab are skipped without it.
 */
internal fun login(index: Int = 2, fresh: Boolean = false): Account {
    assumeTrue(InstrumentationRegistry.getArguments().getString("lab") == "true")
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    // The app would sync in the middle of a test that has yet to do so itself.
    WorkManager.getInstance(context).cancelAllWork().result.get()
    val data = JSONObject(File(context.filesDir, "account$index.json").readText())
    val email = data.getString("email")
    val server = "http://127.0.0.1:18760"
    fun Account.works() =
        runCatching {
                val session = JSONObject(request("GET", "/api/auth/get-session"))
                session.getJSONObject("user").getString("id") == user
            }
            .getOrDefault(false)
    val current = if (fresh) null else Account.restore(context)
    if (current?.url == server && current.email == email && current.works()) return current
    while (true) try {
        return Account.signIn(context, server, email, data.getString("password"))
    } catch (e: ApiFailure) {
        // The server takes ten sign-ins a minute, and the whole suite needs more.
        if (e.status != 429) throw e
        Thread.sleep(10_000)
    }
}

/** Deletes [note] for good here, and on the server with the next sync if it has got there. */
internal fun Account.forget(note: JSONObject) =
    db.save(note.put("trashedAt", "${Instant.now()}").put("purge", true))
