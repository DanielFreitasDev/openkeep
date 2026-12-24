package dev.openkeep.android

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.KeyStore
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.update
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

class ApiFailure(val status: Int, val code: String = "") : IOException("HTTP $status") {
    /** Whether it is OpenKeep that does not know what was asked for, and not a proxy before it. */
    val isGone
        get() = status == 404 && code == "not_found"

    /** Whether OpenKeep has understood what was asked for and will not do it, now or later. */
    val isRefusal
        get() = status in setOf(400, 403, 404, 409) && code.isNotEmpty() && !isGone

    /** Whether it has nothing to do with what was asked for, so that another try may go well. */
    val isPassing
        get() = status == 401 || status == 429 || status >= 500
}

fun origin(value: String): String {
    val input = value.trim()
    require(
        input.isNotEmpty() &&
            input.none { it.isWhitespace() || it.isISOControl() || it in "@\\?#%" }
    )
    val absolute = if ("://" in input) input else "https://$input"
    require(
        absolute.substringAfter("://").removeSuffix("/").let {
            it.isNotEmpty() && '/' !in it && !it.endsWith(':')
        }
    )
    val url = absolute.toHttpUrl()
    require(url.isHttps || url.host in listOf("127.0.0.1", "localhost", "::1"))
    require(
        url.username.isEmpty() &&
            url.password.isEmpty() &&
            url.encodedPath == "/" &&
            url.query == null &&
            url.fragment == null
    )
    return url.toString().removeSuffix("/")
}

internal object Vault {
    private const val alias = "OpenKeep.session"

    @Synchronized
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return store.getKey(alias, null) as? SecretKey
            ?: KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
                init(
                    KeyGenParameterSpec.Builder(
                            alias,
                            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                        )
                        .setBlockModes("GCM")
                        .setEncryptionPaddings("NoPadding")
                        .build()
                )
                generateKey()
            }
    }

    fun seal(data: String): String =
        Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.ENCRYPT_MODE, key())
            Base64.encodeToString(iv + doFinal(data.toByteArray()), Base64.NO_WRAP)
        }

    fun open(data: String): String =
        Cipher.getInstance("AES/GCM/NoPadding").run {
            val bytes = Base64.decode(data, Base64.NO_WRAP)
            init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
            String(doFinal(bytes, 12, bytes.size - 12))
        }
}

class Account
private constructor(
    val context: Context,
    val url: String,
    val user: String,
    val email: String,
    private val cookies: MutableMap<String, String>,
    private var grant: JSONObject? = null,
    private val sessionId: String = UUID.randomUUID().toString(),
) {
    val key = UUID.nameUUIDFromBytes("$url/$user".toByteArray()).toString()
    val usesBrowser
        get() = grant != null

    /** What this device remembers of the account besides its notes. */
    internal val memory by lazy { context.getSharedPreferences(key, Context.MODE_PRIVATE) }
    private val directory by lazy { File(context.filesDir, key).apply { mkdirs() } }
    val db by lazy { Store.of(context, key) }
    private val clientId = UUID.randomUUID().toString()
    private val client =
        OkHttpClient.Builder()
            .followRedirects(false)
            .retryOnConnectionFailure(false)
            .cookieJar(
                object : CookieJar {
                    override fun loadForRequest(url: HttpUrl) =
                        synchronized(cookies) {
                            cookies.values
                                .mapNotNull { Cookie.parse(url, it) }
                                .filter {
                                    it.matches(url) && it.expiresAt > System.currentTimeMillis()
                                }
                        }

                    override fun saveFromResponse(url: HttpUrl, received: List<Cookie>) {
                        synchronized(cookies) {
                            for (c in received) {
                                if (c.expiresAt <= System.currentTimeMillis())
                                    cookies.remove(c.name)
                                else cookies[c.name] = c.toString()
                            }
                            if (user.isNotEmpty() && !usesBrowser)
                                synchronized(sessions) {
                                    if (stored(context, key)?.sessionId == sessionId) persist()
                                }
                        }
                    }
                }
            )
            .build()

    // Treat events as invalidations. Reconciliation always checks pending edits.
    fun events() =
        kotlinx.coroutines.flow
            .callbackFlow<Unit> {
                val socket =
                    client.newWebSocket(
                        Request.Builder().url("$url/api/ws").header("Origin", url).build(),
                        object : WebSocketListener() {
                            override fun onMessage(webSocket: WebSocket, text: String) {
                                if (
                                    runCatching { JSONObject(text).optString("origin") }
                                        .getOrNull() != clientId
                                )
                                    trySend(Unit)
                            }

                            override fun onFailure(
                                webSocket: WebSocket,
                                t: Throwable,
                                response: Response?,
                            ) {
                                channel.close()
                            }

                            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                                channel.close()
                            }
                        },
                    )
                awaitClose { socket.cancel() }
            }
            .conflate()

    private fun persist(activate: Boolean = false) {
        val data =
            obj(
                "url" to url,
                "user" to user,
                "email" to email,
                "cookies" to JSONObject(cookies),
                "grant" to grant,
                "sessionId" to sessionId,
            )
        val edit = prefs(context).edit().putString("session-$key", Vault.seal(data.toString()))
        if (activate)
            edit
                .putString("active", key)
                .putString("url", url)
                .remove("session")
                .remove("authorization")
        check(edit.commit())
    }

    internal fun activate(): Account {
        synchronized(sessions) {
            restore(
                context
            ) // Migrate the legacy single session before changing the active account.
            persist(true)
        }
        Alarms.begin(this)
        refreshDevice()
        return this
    }

    private fun refreshDevice() {
        Alarms.checkSoon(context)
        NotesWidget.refresh(context)
    }

    /** Whether somebody is still signed in with the session this one stands for. */
    internal val isSignedIn
        get() = synchronized(sessions) { stored(context, key)?.sessionId == sessionId }

    fun logout() {
        val wasActive =
            synchronized(sessions) {
                if (stored(context, key)?.sessionId != sessionId) return
                val edit = prefs(context).edit().remove("session-$key").remove("authorization")
                val current = active(context) == key
                if (current) edit.remove("active").remove("session")
                check(edit.commit())
                current
            }
        if (wasActive) refreshDevice() else Alarms.checkSoon(context)
        client.dispatcher.cancelAll()
        synchronized(cookies) { cookies.clear() }
    }

    // The sync worker, editor and foreground refresh can have separate Account objects.
    // Re-read the latest rotation before using a one-use refresh token.
    private fun accessToken(rejected: String? = null): String =
        synchronized(tokenRotation) {
            val latest =
                stored(context, key)?.takeIf { it.sessionId == sessionId } ?: throw ApiFailure(401)
            var current = latest.grant ?: throw ApiFailure(401)
            if (
                current.getLong("until") <= System.currentTimeMillis() + 30000 ||
                    current.getString("access") == rejected
            ) {
                current = renew(url, current)
                synchronized(sessions) {
                    if (stored(context, key)?.sessionId != sessionId) throw ApiFailure(401)
                    latest.grant = current
                    latest.persist()
                }
            }
            grant = current
            current.getString("access")
        }

    internal fun endRemoteSession() {
        val token = grant
        if (token != null) revoke(url, token)
        else request("POST", "/api/auth/sign-out", JSONObject())
    }

    internal fun <T> send(
        method: String,
        path: String,
        payload: RequestBody?,
        read: (ResponseBody) -> T,
    ): T {
        require(path.startsWith("/api/"))
        val req =
            Request.Builder()
                .url(url + if (path.hasIds) outward(path) else path)
                .header("Origin", url)
                .header("X-Client-Id", clientId)
                .method(
                    method,
                    payload
                        ?: if (method in listOf("POST", "PUT", "PATCH"))
                            ByteArray(0).toRequestBody()
                        else null,
                )
                .build()
        val token = if (usesBrowser) accessToken() else null
        fun execute(bearer: String?) =
            client
                .newCall(
                    if (bearer == null) req
                    else req.newBuilder().header("Authorization", "Bearer $bearer").build()
                )
                .execute()
        var response = execute(token)
        if (response.code == 401 && token != null) {
            response.close()
            response = execute(accessToken(token))
        }
        return response.use {
            if (!it.isSuccessful) {
                val problem = runCatching { JSONObject(it.body?.string().orEmpty()) }.getOrNull()
                throw ApiFailure(it.code, problem?.optString("code").orEmpty())
            }
            read(requireNotNull(it.body))
        }
    }

    fun request(method: String, path: String, body: JSONObject? = null): String {
        val payload = body?.toString()?.let { if (path.hasIds) outward(it) else it }
        val answer =
            send(method, path, payload?.toRequestBody("application/json".toMediaType())) {
                it.string()
            }
        return if (path.hasIds) inward(answer) else answer
    }

    /** [text] with the ids that the server knows instead of those that things were born with. */
    internal fun outward(text: String) = renamed(text, db.realIds())

    /** [text] from the server with the ids that things have here. */
    internal fun inward(text: String) =
        renamed(text, db.realIds().entries.associate { (mine, real) -> real to mine })

    fun file(id: String): File {
        UUID.fromString(id)
        return File(directory, id)
    }

    /** The bytes of an attachment, which a change of it may still keep to this device. */
    fun file(entry: JSONObject) = file(entry.optString("file").ifEmpty { entry.id })

    /** The strokes of the drawing [id]. */
    private fun strokes(id: String) = File(directory, "$id.json")

    /** The strokes of a drawing. Those that are not on this device come from the server. */
    fun strokes(entry: JSONObject): JSONObject {
        val id = file(entry).name
        if (!strokes(id).exists()) {
            // Up to version 1.61 those that were still to be sent waited in the change itself.
            val waiting = db.uploads().find { it.id == id }?.optString("drawing").orEmpty()
            if (waiting.isEmpty()) fetchStrokes(entry.id) else putStrokes(id, waiting)
        }
        return JSONObject(strokes(id).readText())
    }

    fun fetchStrokes(id: String) = putStrokes(id, request("GET", "/api/attachments/$id/drawing"))

    private fun putStrokes(id: String, strokes: String) =
        put(File(directory, "$id.json.part").apply { writeText(strokes) }, strokes(id))

    /**
     * Adds [file] to the note [note], where it goes along with its [strokes] if it is a drawing. It
     * may [replace] an earlier drawing. Answers the attachment as the note has it now. Whoever
     * changed all there is to change has to [announce] it.
     */
    fun attach(
        note: String,
        file: File,
        kind: String,
        mime: String,
        strokes: JSONObject? = null,
        replace: String? = null,
    ): JSONObject {
        require(kind in listOf("attachments", "files", "audio", "drawings"))
        val change =
            obj(
                "note" to note,
                "kind" to kind,
                "mime" to mime,
                "name" to file.name,
                "at" to Instant.now().toString(),
            )
        if (kind == "attachments" || kind == "drawings") {
            val size = pictureSize(file)
            change.put("width", size.width).put("height", size.height)
        }
        if (strokes != null) change.put("photoAttachmentId", strokes.photo)
        synchronized(queueing) {
            // Of a drawing the server only needs to see the latest version.
            val waiting = if (replace == null) null else db.uploads().find { it.brings(replace) }
            change.put("id", waiting?.id ?: UUID.randomUUID().toString())
            if (change.id != replace) change.put("replace", replace)
            if (strokes != null) putStrokes(change.id, "$strokes")
            put(file, file(change.id))
            db.upload(change)
        }
        return change.entry().put("id", replace ?: change.id)
    }

    private fun put(file: File, place: File) {
        Files.move(file.toPath(), place.toPath(), StandardCopyOption.REPLACE_EXISTING)
    }

    /** Whether this change will bring [drawing] to the server, which knows nothing of it so far. */
    private fun JSONObject.brings(drawing: String) =
        id != sending &&
            getString("kind") == "drawings" &&
            (optString("replace") == drawing ||
                id == drawing && !memory.contains(sendingKey(drawing)))

    /** Takes attachments away from the note [note]. */
    fun detach(note: String, ids: List<String>) {
        for (id in ids) db.upload(
            obj(
                "id" to UUID.randomUUID().toString(),
                "note" to note,
                "kind" to REMOVED,
                "replace" to id,
            )
        )
    }

    /** Lets the screens and the server know of changed attachments. */
    fun announce() {
        mediaChanges.update { it + 1 }
        schedule(context)
    }

    /**
     * Has [send] take the change [id] to the server. Until that is done, no other version takes its
     * place. By now it may also be another one than a moment ago, or none at all.
     */
    fun hand(id: String, send: (JSONObject) -> Unit) {
        val change =
            synchronized(queueing) { db.uploads().find { it.id == id }?.also { sending = id } }
                ?: return
        try {
            send(change)
        } finally {
            synchronized(queueing) { sending = null }
        }
    }

    /** The server has [change] now, as the attachment [stored]. What went there also stays here. */
    fun keep(change: JSONObject, stored: JSONObject) {
        val id = change.optString("replace").ifEmpty { change.id }
        val places = listOf<(String) -> File>(::file, ::strokes)
        if (id != change.id)
            for (place in places) {
                val from = place(change.id)
                // With its time, or the picture would seem to be another one.
                if (from.exists())
                    Files.copy(
                        from.toPath(),
                        place(id).toPath(),
                        StandardCopyOption.REPLACE_EXISTING,
                        StandardCopyOption.COPY_ATTRIBUTES,
                    )
            }
        val real = stored.id
        db.uploaded(change, stored.put("id", id), real)
        cached(stored)
        if (id != change.id) for (place in places) place(change.id).delete()
    }

    /** Notes that this device has the bytes of [stored] as they are now. */
    fun cached(stored: JSONObject) =
        memory.edit { putString("cache-" + stored.id, stored.optString("updatedAt")) }

    /** Whether this device has the bytes of [stored] as they are now. */
    fun isCached(stored: JSONObject) =
        file(stored.id).exists() &&
            memory.getString("cache-" + stored.id, null) == stored.optString("updatedAt")

    /** Deletes what belongs to none of the attachments [kept], unless it is recent. */
    fun sweep(kept: Set<String>) {
        val old = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1)
        for (file in directory.listFiles().orEmpty()) {
            if (file.name.substringBefore('.') in kept || file.lastModified() > old) continue
            file.delete()
            memory.edit { remove("cache-" + file.name) }
        }
    }

    companion object {
        private val id = Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")

        private fun renamed(text: String, names: Map<String, String>) =
            if (names.isEmpty()) text else id.replace(text) { names[it.value] ?: it.value }

        /** Whether what goes to or comes from this path may name something that was made here. */
        private val String.hasIds
            get() = listOf("notes", "labels", "attachments").any { startsWith("/api/$it") }

        fun prefs(c: Context) = c.getSharedPreferences("settings", Context.MODE_PRIVATE)

        fun active(c: Context) = prefs(c).getString("active", null)

        /** The change to an attachment that is on its way to the server. */
        private var sending: String? = null
        private val queueing = Any()

        /** What the note had before the drawing [id] was first sent is remembered under this. */
        fun sendingKey(id: String) = "sending-$id"

        private val sessions = Any()
        private val tokenRotation = Any()

        private fun stored(c: Context, key: String): Account? {
            val prefs = prefs(c)
            val data =
                prefs.getString("session-$key", null)
                    ?: if (active(c) == key) prefs.getString("session", null) else null
            if (data == null) return null
            val json = JSONObject(Vault.open(data))
            val jar = json.getJSONObject("cookies")
            return Account(
                    c.applicationContext,
                    origin(json.getString("url")),
                    json.getString("user"),
                    json.getString("email"),
                    jar.keys().asSequence().associateWith { jar.getString(it) }.toMutableMap(),
                    json.optJSONObject("grant"),
                    json.optString("sessionId", key),
                )
                .also { check(it.key == key) }
        }

        fun restore(c: Context): Account? =
            synchronized(sessions) {
                val account = stored(c, active(c) ?: return null)
                if (prefs(c).contains("session")) account?.persist(true)
                account
            }

        internal fun saved(c: Context): List<Account> =
            synchronized(sessions) {
                restore(c)
                prefs(c)
                    .all
                    .keys
                    .filter { it.startsWith("session-") }
                    .mapNotNull {
                        runCatching { stored(c, it.removePrefix("session-")) }.getOrNull()
                    }
                    .sortedWith(compareBy({ it.email }, { it.url }))
            }

        internal fun select(c: Context, key: String): Account {
            val a =
                synchronized(sessions) {
                    val selected = requireNotNull(stored(c, key))
                    check(
                        prefs(c)
                            .edit()
                            .putString("active", key)
                            .putString("url", selected.url)
                            .remove("authorization")
                            .commit()
                    )
                    selected
                }
            a.refreshDevice()
            return a
        }

        internal fun connected(
            c: Context,
            url: String,
            user: String,
            email: String,
            grant: JSONObject,
        ) = Account(c.applicationContext, url, user, email, mutableMapOf(), grant).activate()

        internal fun temporary(c: Context, instance: String) =
            Account(c.applicationContext, origin(instance), "", "", mutableMapOf())

        fun signIn(c: Context, instance: String, email: String, password: String): Account {
            val login = temporary(c, instance)
            login.request(
                "POST",
                "/api/auth/sign-in/email",
                obj("email" to email.trim(), "password" to password),
            )
            return login.confirm()
        }
    }

    internal fun confirm(): Account {
        val identity = JSONObject(request("GET", "/api/auth/get-session")).getJSONObject("user")
        return Account(context, url, identity.getString("id"), identity.getString("email"), cookies)
            .apply { name = identity.optString("name") }
            .activate()
    }
}
