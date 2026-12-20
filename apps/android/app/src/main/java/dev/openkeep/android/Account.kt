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
    val url = value.trim().toHttpUrl()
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

private object Vault {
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
) {
    val key = UUID.nameUUIDFromBytes("$url/$user".toByteArray()).toString()
    private val directory = File(context.filesDir, key).apply { mkdirs() }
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
                                .filter { it.matches(url) }
                        }

                    override fun saveFromResponse(url: HttpUrl, received: List<Cookie>) {
                        synchronized(cookies) {
                            for (c in received) {
                                if (c.expiresAt <= System.currentTimeMillis())
                                    cookies.remove(c.name)
                                else cookies[c.name] = c.toString()
                            }
                            if (user.isNotEmpty() && active(context) == key) persist()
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

    private fun persist() {
        val data =
            obj("url" to url, "user" to user, "email" to email, "cookies" to JSONObject(cookies))
        check(
            prefs(context)
                .edit()
                .putString("session", Vault.seal(data.toString()))
                .putString("active", key)
                .commit()
        )
    }

    fun logout() {
        prefs(context).edit().remove("active").remove("session").commit()
        context.getSystemService(android.app.NotificationManager::class.java).cancelAll()
        NotesWidget.refresh(context)
        client.dispatcher.cancelAll()
        synchronized(cookies) { cookies.clear() }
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
        return client.newCall(req).execute().use {
            if (!it.isSuccessful) throw ApiFailure(it.code)
            read(requireNotNull(it.body))
        }
    }

    fun request(method: String, path: String, body: JSONObject? = null) =
        send(method, path, body?.toString()?.toRequestBody("application/json".toMediaType())) {
            it.string()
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

        fun restore(c: Context): Account? {
            val data = prefs(c).getString("session", null) ?: return null
            val json = JSONObject(Vault.open(data))
            val jar = json.getJSONObject("cookies")
            return Account(
                c.applicationContext,
                origin(json.getString("url")),
                json.getString("user"),
                json.getString("email"),
                jar.keys().asSequence().associateWith { jar.getString(it) }.toMutableMap(),
            )
        }

        fun signIn(c: Context, instance: String, email: String, password: String): Account {
            val temporary = Account(c.applicationContext, origin(instance), "", "", mutableMapOf())
            temporary.request(
                "POST",
                "/api/auth/sign-in/email",
                obj("email" to email.trim(), "password" to password),
            )
            val identity =
                JSONObject(temporary.request("GET", "/api/auth/get-session")).getJSONObject("user")
            return Account(
                    c.applicationContext,
                    temporary.url,
                    identity.getString("id"),
                    identity.getString("email"),
                    temporary.cookies,
                )
                .apply { persist() }
        }
    }
}
