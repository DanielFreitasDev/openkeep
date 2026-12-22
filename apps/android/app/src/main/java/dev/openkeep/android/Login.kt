package dev.openkeep.android

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.*
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.io.IOException
import javax.net.ssl.SSLException
import kotlinx.coroutines.*
import org.json.JSONException
import org.json.JSONObject

private enum class Form {
    Server,
    SignIn,
    Register,
    Reset,
    Totp,
    Backup,
}

private fun message(e: Exception, form: Form) =
    when {
        e is SSLException -> R.string.auth_certificate
        e is ApiFailure && e.status == 429 -> R.string.auth_retry
        e is ApiFailure && e.status >= 500 -> R.string.auth_unavailable
        e is IOException && e !is ApiFailure -> R.string.auth_unavailable
        form == Form.Server && e is IllegalArgumentException -> R.string.auth_invalid
        form == Form.Server && (e is JSONException || e is ApiFailure) -> R.string.auth_wrong
        form == Form.Register -> R.string.auth_signup_error
        form == Form.Totp || form == Form.Backup -> R.string.auth_bad_code
        e is ApiFailure && e.status == 401 -> R.string.auth_denied
        else -> R.string.auth_failed
    }

@Composable
internal fun Login(cancel: (() -> Unit)? = null, done: (Account) -> Unit) {
    val c = LocalContext.current
    val prefs = Account.prefs(c)
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var address by rememberSaveable { mutableStateOf(prefs.getString("url", "").orEmpty()) }
    var auto by rememberSaveable { mutableStateOf(address.isNotBlank()) }
    var saved by remember { mutableStateOf(prefs.getStringSet("servers", emptySet()).orEmpty()) }
    var server by remember { mutableStateOf<Server?>(null) }
    var form by remember { mutableStateOf(Form.Server) }
    var email by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var visible by remember { mutableStateOf(false) }
    var challenge by remember { mutableStateOf<Account?>(null) }
    var error by remember { mutableIntStateOf(0) }
    var sent by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val second = form == Form.Totp || form == Form.Backup
    val instance = server
    fun show(next: Form) {
        form = next
        focus.clearFocus()
        visible = false
        error = 0
        sent = false
        code = ""
        password = ""
        if (next != Form.Totp && next != Form.Backup) challenge = null
        if (next == Form.Server) {
            server = null
            email = ""
            auto = false
        }
    }
    fun back() {
        when (form) {
            Form.Server -> cancel?.invoke()
            Form.SignIn -> show(Form.Server)
            else -> show(Form.SignIn)
        }
    }
    BackHandler(form != Form.Server || cancel != null) { if (!busy) back() }
    fun attempt(work: suspend () -> Unit) {
        if (busy) return
        busy = true
        sent = false
        error = 0
        scope.launch {
            try {
                work()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = message(e, form)
            } finally {
                busy = false
            }
        }
    }
    val valid =
        when (form) {
            Form.Server -> address.isNotBlank()
            Form.Reset -> email.isNotBlank()
            Form.Totp,
            Form.Backup -> code.isNotBlank()
            else -> email.isNotBlank() && password.isNotEmpty()
        }
    fun submit() {
        if (!valid) return
        focus.clearFocus()
        attempt {
            if (instance == null) {
                val result = withContext(Dispatchers.IO) { discover(address) }
                address = result.url
                server = result
                saved = saved + address
                auto = true
                prefs.edit().putString("url", address).putStringSet("servers", saved).apply()
                show(Form.SignIn)
            } else {
                val a = challenge ?: Account.temporary(c, instance.url)
                val (endpoint, payload) =
                    when (form) {
                        Form.Totp,
                        Form.Backup -> {
                            val method =
                                if (form == Form.Totp) "verify-totp" else "verify-backup-code"
                            "two-factor/$method" to obj("code" to code.trim())
                        }
                        Form.Register ->
                            "sign-up/email" to
                                obj(
                                    "email" to email.trim(),
                                    "password" to password,
                                    "name" to name.trim().ifBlank { email.substringBefore('@') },
                                )
                        Form.Reset ->
                            "request-password-reset" to
                                obj(
                                    "email" to email.trim(),
                                    "redirectTo" to instance.url + "/reset-password",
                                )
                        else ->
                            "sign-in/email" to obj("email" to email.trim(), "password" to password)
                    }
                val reply =
                    withContext(Dispatchers.IO) {
                        JSONObject(a.request("POST", "/api/auth/$endpoint", payload))
                    }
                when {
                    form == Form.Reset -> {
                        show(Form.SignIn)
                        sent = true
                    }
                    reply.optBoolean("twoFactorRedirect") -> {
                        challenge = a
                        show(Form.Totp)
                    }
                    else -> done(withContext(Dispatchers.IO) { a.confirm() })
                }
            }
        }
    }
    LaunchedEffect(Unit) { if (auto && address.isNotEmpty()) submit() }
    val shape = RoundedCornerShape(16.dp)
    val button =
        when (form) {
            Form.Server -> R.string.auth_next
            Form.Register -> R.string.auth_create
            Form.Reset -> R.string.auth_reset
            else -> R.string.login
        }
    Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
        Column(
            Modifier.align(Alignment.TopCenter)
                .widthIn(max = 464.dp)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 28.dp, vertical = 48.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
        ) {
            Image(
                painterResource(R.drawable.notebook),
                null,
                Modifier.size(if (instance == null) 88.dp else 64.dp),
            )
            Text(
                if (instance == null) stringResource(R.string.auth_welcome) else "OpenKeep",
                style = MaterialTheme.typography.headlineMedium,
                textAlign = TextAlign.Center,
            )
            if (instance == null) {
                Text(
                    stringResource(R.string.auth_intro),
                    textAlign = TextAlign.Center,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 12.dp),
                )
                OutlinedTextField(
                    address,
                    {
                        address = it
                        error = 0
                        auto = false
                    },
                    Modifier.fillMaxWidth(),
                    enabled = !busy,
                    singleLine = true,
                    label = { Text(stringResource(R.string.auth_server)) },
                    leadingIcon = { Icon(Icons.Outlined.Language, null) },
                    shape = shape,
                    isError = error != 0,
                    keyboardOptions =
                        KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                    keyboardActions = KeyboardActions(onGo = { submit() }),
                )
            } else {
                TextButton({ show(Form.Server) }, enabled = !busy) {
                    Icon(Icons.Outlined.Dns, null, Modifier.size(20.dp))
                    Text(instance.url, Modifier.padding(horizontal = 8.dp).weight(1f, false))
                    Icon(
                        Icons.Outlined.Edit,
                        stringResource(R.string.auth_change),
                        Modifier.size(18.dp),
                    )
                }
                if (second) {
                    OutlinedTextField(
                        code,
                        { code = it },
                        Modifier.fillMaxWidth(),
                        enabled = !busy,
                        singleLine = true,
                        shape = shape,
                        label = { Text(stringResource(R.string.auth_code)) },
                        keyboardOptions =
                            KeyboardOptions(
                                keyboardType =
                                    if (form == Form.Totp) KeyboardType.NumberPassword
                                    else KeyboardType.Password,
                                imeAction = ImeAction.Done,
                            ),
                        keyboardActions = KeyboardActions(onDone = { submit() }),
                    )
                    TextButton(
                        { show(if (form == Form.Totp) Form.Backup else Form.Totp) },
                        enabled = !busy,
                    ) {
                        Text(
                            stringResource(
                                if (form == Form.Totp) R.string.auth_backup else R.string.auth_totp
                            )
                        )
                    }
                } else {
                    if (form == Form.Register)
                        OutlinedTextField(
                            name,
                            { name = it },
                            Modifier.fillMaxWidth(),
                            enabled = !busy,
                            label = { Text(stringResource(R.string.auth_name)) },
                            singleLine = true,
                            shape = shape,
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                        )
                    OutlinedTextField(
                        email,
                        { email = it },
                        Modifier.fillMaxWidth(),
                        enabled = !busy,
                        singleLine = true,
                        shape = shape,
                        label = { Text(stringResource(R.string.email)) },
                        keyboardOptions =
                            KeyboardOptions(
                                keyboardType = KeyboardType.Email,
                                imeAction =
                                    if (form == Form.Reset) ImeAction.Send else ImeAction.Next,
                            ),
                        keyboardActions = KeyboardActions(onSend = { submit() }),
                    )
                    if (form != Form.Reset)
                        OutlinedTextField(
                            password,
                            { password = it },
                            Modifier.fillMaxWidth(),
                            enabled = !busy,
                            label = { Text(stringResource(R.string.password)) },
                            singleLine = true,
                            shape = shape,
                            keyboardOptions =
                                KeyboardOptions(
                                    keyboardType = KeyboardType.Password,
                                    imeAction = ImeAction.Done,
                                ),
                            keyboardActions = KeyboardActions(onDone = { submit() }),
                            visualTransformation =
                                if (visible) VisualTransformation.None
                                else PasswordVisualTransformation(),
                            trailingIcon = {
                                IconButton({ visible = !visible }) {
                                    Icon(
                                        if (visible) Icons.Outlined.VisibilityOff
                                        else Icons.Outlined.Visibility,
                                        stringResource(
                                            if (visible) R.string.auth_hide else R.string.auth_show
                                        ),
                                    )
                                }
                            },
                        )
                }
            }
            if (error != 0 || sent)
                Text(
                    stringResource(if (sent) R.string.auth_sent else error),
                    color =
                        if (sent) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.error,
                )
            Button(
                ::submit,
                Modifier.fillMaxWidth().heightIn(min = 52.dp),
                enabled = valid && !busy,
            ) {
                if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp)
                else Text(stringResource(button))
            }
            if (instance != null && form == Form.SignIn) {
                if (instance.browser) {
                    OutlinedButton(
                        {
                            attempt {
                                val intent =
                                    withContext(Dispatchers.IO) { beginBrowserLogin(c, instance) }
                                c.startActivity(intent)
                            }
                        },
                        Modifier.fillMaxWidth().heightIn(min = 52.dp),
                        enabled = !busy,
                    ) {
                        Icon(Icons.Outlined.OpenInBrowser, null, Modifier.size(22.dp))
                        Spacer(Modifier.width(10.dp))
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(stringResource(R.string.auth_browser))
                            Text(
                                (instance.providers + stringResource(R.string.auth_passkey))
                                    .joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                }
                if (instance.reset)
                    TextButton({ show(Form.Reset) }, enabled = !busy) {
                        Text(stringResource(R.string.auth_reset))
                    }
                if (instance.signup)
                    TextButton({ show(Form.Register) }, enabled = !busy) {
                        Text(stringResource(R.string.auth_create))
                    }
            }
            if (instance == null && saved.isNotEmpty() && !busy) {
                Text(
                    stringResource(R.string.auth_saved),
                    style = MaterialTheme.typography.labelLarge,
                )
                for (url in saved.sorted()) Row(verticalAlignment = Alignment.CenterVertically) {
                    TextButton(
                        {
                            address = url
                            submit()
                        },
                        Modifier.weight(1f),
                    ) {
                        Text(url)
                    }
                    IconButton({
                        saved = saved - url
                        val edit =
                            prefs.edit().putStringSet("servers", saved).remove("oauth-client-$url")
                        if (url == prefs.getString("url", null)) edit.remove("url")
                        if (address == url) address = ""
                        edit.apply()
                    }) {
                        Icon(Icons.Outlined.Close, stringResource(R.string.auth_forget))
                    }
                }
            }
        }
        if (form != Form.Server || cancel != null)
            IconButton(::back, enabled = !busy) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, stringResource(R.string.ed_back))
            }
    }
}
