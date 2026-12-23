package dev.openkeep.android

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.lifecycle.lifecycleScope
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

internal data class Server(
    val url: String,
    val signup: Boolean,
    val reset: Boolean,
    val providers: List<String>,
    val browser: Boolean,
)

private const val oauth = "/api/auth/oauth2"
private const val scopes = "openid email offline_access"
private val callback = BuildConfig.APPLICATION_ID + ":/oauth2redirect"
private val externalClient =
    OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(false).build()

private fun requestJson(url: String, body: RequestBody? = null, token: String? = null): JSONObject {
    val request = Request.Builder().url(url)
    if (body != null) request.post(body)
    if (token != null) request.header("Authorization", "Bearer $token")
    return externalClient.newCall(request.build()).execute().use {
        if (!it.isSuccessful) throw ApiFailure(it.code)
        JSONObject(requireNotNull(it.body).string())
    }
}

internal fun discover(address: String): Server {
    val url = origin(address)
    val meta = requestJson("$url/api/meta")
    val methods = meta.getJSONObject("oauth")
    val providers = buildList {
        if (methods.getBoolean("google")) add("Google")
        if (methods.getBoolean("github")) add("GitHub")
        if (!methods.isNull("oidc")) add(methods.getString("oidc"))
    }
    val signup = meta.getBoolean("signupEnabled") && meta.getBoolean("passwordSignupEnabled")
    val reset = meta.getBoolean("passwordReset")
    val browser =
        runCatching {
                val info = requestJson("$url/.well-known/oauth-authorization-server")
                info.getString("issuer") == "$url/api/auth" &&
                    info.getString("authorization_endpoint") == "$url$oauth/authorize" &&
                    info.getString("token_endpoint") == "$url$oauth/token" &&
                    info.getString("userinfo_endpoint") == "$url$oauth/userinfo" &&
                    info.getString("registration_endpoint") == "$url$oauth/register"
            }
            .getOrDefault(false)
    return Server(url, signup, reset, providers, browser)
}

private fun encode(bytes: ByteArray) = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

internal fun challenge(verifier: String) =
    encode(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))

private fun nonce() = encode(ByteArray(32).also { SecureRandom().nextBytes(it) })

// Authorization always goes to the validated instance in an external browser.
// Only the one-use authorization code and state travel through the callback.
internal fun beginBrowserLogin(c: Context, server: Server): Intent {
    require(server.browser)
    val url = server.url
    val prefs = Account.prefs(c)
    val clientKey = "oauth-client-$url"
    val client =
        prefs.getString(clientKey, null)
            ?: run {
                val registration =
                    obj(
                        "application_type" to "native",
                        "client_name" to "OpenKeep Android",
                        "scope" to scopes,
                        "token_endpoint_auth_method" to "none",
                        "redirect_uris" to JSONArray().put(callback),
                        "grant_types" to JSONArray().put("authorization_code").put("refresh_token"),
                    )
                requestJson(
                        "$url$oauth/register",
                        registration.toString().toRequestBody("application/json".toMediaType()),
                    )
                    .getString("client_id")
                    .also { prefs.edit { putString(clientKey, it) } }
            }
    val state = nonce()
    val verifier = nonce()
    val pending =
        obj(
            "state" to state,
            "verifier" to verifier,
            "url" to url,
            "client" to client,
            "started" to System.currentTimeMillis(),
        )
    check(prefs.edit().putString("authorization", Vault.seal(pending.toString())).commit())
    val target =
        "$url$oauth/authorize"
            .toHttpUrl()
            .newBuilder()
            .addQueryParameter("client_id", client)
            .addQueryParameter("redirect_uri", callback)
            .addQueryParameter("scope", scopes)
            .addQueryParameter("resource", "$url/api/mcp")
            .addQueryParameter("response_type", "code")
            .addQueryParameter("state", state)
            .addQueryParameter("code_challenge", challenge(verifier))
            .addQueryParameter("code_challenge_method", "S256")
            .build()
    return Intent(Intent.ACTION_VIEW, target.toString().toUri())
        .addCategory(Intent.CATEGORY_BROWSABLE)
}

private fun tokens(url: String, client: String, body: FormBody.Builder): JSONObject {
    val grant =
        requestJson(
            "$url$oauth/token",
            body.add("client_id", client).add("resource", "$url/api/mcp").build(),
        )
    return obj(
        "client" to client,
        "access" to grant.getString("access_token"),
        "refresh" to grant.getString("refresh_token"),
        "until" to System.currentTimeMillis() + grant.getLong("expires_in") * 1000,
    )
}

internal fun renew(url: String, grant: JSONObject): JSONObject =
    try {
        tokens(
            url,
            grant.getString("client"),
            FormBody.Builder()
                .add("grant_type", "refresh_token")
                .add("refresh_token", grant.getString("refresh")),
        )
    } catch (failure: ApiFailure) {
        if (failure.status == 400) throw ApiFailure(401)
        throw failure
    }

internal fun revoke(url: String, grant: JSONObject) {
    for (field in listOf("access", "refresh")) {
        val form =
            FormBody.Builder()
                .add("client_id", grant.getString("client"))
                .add("token", grant.getString(field))
                .add("token_type_hint", field + "_token")
                .build()
        externalClient
            .newCall(Request.Builder().url("$url$oauth/revoke").post(form).build())
            .execute()
            .close()
    }
}

@Synchronized
private fun consume(c: Context, uri: Uri): JSONObject {
    require(uri.toString().substringBefore('?') == callback && uri.fragment == null)
    val prefs = Account.prefs(c)
    val pending = JSONObject(Vault.open(requireNotNull(prefs.getString("authorization", null))))
    require(uri.getQueryParameters("state").single() == pending.getString("state"))
    require(System.currentTimeMillis() - pending.getLong("started") in 0L..600000L)
    check(prefs.edit().remove("authorization").commit())
    return pending
}

internal fun finishBrowserLogin(c: Context, uri: Uri): Account {
    val pending = consume(c, uri)
    val url = origin(pending.getString("url"))
    val grant =
        tokens(
            url,
            pending.getString("client"),
            FormBody.Builder()
                .add("grant_type", "authorization_code")
                .add("code", uri.getQueryParameters("code").single())
                .add("redirect_uri", callback)
                .add("code_verifier", pending.getString("verifier")),
        )
    val profile = requestJson("$url$oauth/userinfo", token = grant.getString("access"))
    return Account.connected(c, url, profile.getString("sub"), profile.getString("email"), grant)
}

class BrowserCallbackActivity : ComponentActivity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        lifecycleScope.launch {
            val result =
                withContext(Dispatchers.IO) {
                    runCatching {
                        finishBrowserLogin(applicationContext, requireNotNull(intent.data))
                    }
                }
            if (result.isSuccess) {
                startActivity(
                    Intent(this@BrowserCallbackActivity, MainActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            } else
                Toast.makeText(
                        this@BrowserCallbackActivity,
                        R.string.auth_blocked,
                        Toast.LENGTH_LONG,
                    )
                    .show()
            finish()
        }
    }
}
