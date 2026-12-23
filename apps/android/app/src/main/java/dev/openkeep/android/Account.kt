package dev.openkeep.android

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.File
import java.io.IOException
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.conflate
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

open class ApiFailure(val status: Int) : IOException("HTTP $status")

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

    private val directory by lazy { File(context.filesDir, key).apply { mkdirs() } }
    val db by lazy { Store(context, key) }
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
        refreshDevice()
        return this
    }

    private fun refreshDevice() {
        context.getSystemService(android.app.NotificationManager::class.java).cancelAll()
        NotesWidget.refresh(context)
    }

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
        if (wasActive) refreshDevice()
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
                .url(url + path)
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
            if (!it.isSuccessful) throw ApiFailure(it.code)
            read(requireNotNull(it.body))
        }
    }

    fun request(method: String, path: String, body: JSONObject? = null): String {
        // A label made here keeps the id it was born with. Only the server knows it by another.
        val labelled = path.startsWith("/api/notes") || path.startsWith("/api/labels")
        val ids = if (labelled) db.labelIds().entries else emptySet()
        fun real(text: String) =
            ids.fold(text) { all, (mine, real) -> all.replace(mine, real) }
        val payload = body?.toString()?.let(::real)?.toRequestBody("application/json".toMediaType())
        val answer = send(method, real(path), payload) { it.string() }
        return ids.fold(answer) { all, (mine, real) -> all.replace(real, mine) }
    }

    fun file(id: String): File {
        UUID.fromString(id)
        return File(directory, id)
    }

    fun attach(
        noteId: String,
        file: File,
        kind: String,
        mime: String,
        drawing: String? = null,
        replace: String? = null,
    ) {
        require(kind in listOf("attachments", "files", "audio", "drawings"))
        val id = UUID.randomUUID().toString()
        file.copyTo(file(id))
        db.upload(
            obj(
                "id" to id,
                "note" to noteId,
                "kind" to kind,
                "mime" to mime,
                "drawing" to drawing,
                "replace" to replace,
                "name" to file.name,
            )
        )
        schedule(context)
    }

    companion object {
        fun prefs(c: Context) = c.getSharedPreferences("settings", Context.MODE_PRIVATE)

        fun active(c: Context) = prefs(c).getString("active", null)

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
                    .sortedBy { it.email }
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
            .activate()
    }
}
