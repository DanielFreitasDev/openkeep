package dev.openkeep.android

import android.content.Context
import android.util.TypedValue
import android.widget.TextView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.core.view.updateLayoutParams
import androidx.lifecycle.ViewModel
import com.bumptech.glide.Glide
import java.io.File
import kotlin.math.roundToInt
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject

/** The accounts on this device, at hand for the activity that takes over when the screen turns. */
internal class Residents : ViewModel() {
    var accounts by mutableStateOf(emptyList<Account>())
}

/** What stands for the account where Google would show a picture. */
internal val Account.initial
    get() = email.take(1).uppercase()

/**
 * How many pixels the disc of an account is across in [room] dp. Google's apps leave place around
 * it for a gap and a ring, which is thinner where there would be too little left.
 */
internal fun Context.discIn(room: Float): Int {
    fun disc(ring: Float) = pixels(room) - 2 * (pixels(ring) + pixels(2f) + 1)
    return disc(3f).takeIf { it >= pixels(25f) } ?: disc(2f)
}

/**
 * Makes this the disc of [account], [across] pixels wide. It stands for a picture: its letter is as
 * large as that asks for, whatever the size of the letters on the device.
 */
internal fun TextView.show(account: Account, across: Int) {
    updateLayoutParams {
        width = across
        height = across
    }
    keepType(16f, 500)
    setTextSize(TypedValue.COMPLEX_UNIT_PX, (across * .52f).roundToInt().toFloat())
    text = account.initial
}

/** The name of whoever signed in, as far as they have given one and it has reached this device. */
internal var Account.name: String?
    get() = memory.getString(NAME, null)?.takeIf { it.isNotBlank() && it != email }
    set(value) = memory.edit { putString(NAME, value) }

/** Remembers the name that the [notes] from the server have for whoever signed in. */
internal fun Account.learnName(notes: List<JSONObject>) {
    notes
        .firstNotNullOfOrNull { note ->
            note.rows("collaborators").find { it.optString("userId") == user }?.optString("name")
        }
        ?.let { name = it }
}

private const val NAME = "name"

/** The address, with the server if one of [everyone] has the same address on another one. */
internal fun Account.address(everyone: List<Account>) =
    if (everyone.count { it.email == email } < 2) email else "$email · ${url.toUri().host}"

/** Says who is signed in, for those who cannot see it. */
internal fun Context.signedInAs(account: Account) =
    when (val name = account.name) {
        null -> getString(R.string.account_menu_signed_in, account.email)
        else -> getString(R.string.account_menu_signed_in_with, name, account.email)
    }

internal fun Account.signOut(): Account? {
    val revoke = Account.saved(context).find { it.key == key }
    logout()
    val active =
        Account.restore(context)
            ?: Account.saved(context).firstOrNull()?.let { Account.select(context, it.key) }
    runCatching { revoke?.endRemoteSession() }
    return active
}

private suspend fun Account.removeLocal(): Boolean =
    withContext(Dispatchers.IO) {
        syncLock.withLock {
            if (
                Account.active(context) == key ||
                    db.pending().isNotEmpty() ||
                    db.uploads().isNotEmpty() ||
                    db.labelChanges().isNotEmpty()
            )
                return@withLock false
            logout()
            db.delete()
            context.deleteSharedPreferences(key)
            File(context.filesDir, key).deleteRecursively()
            Glide.get(context).clearDiskCache()
            val edit = Account.prefs(context).edit()
            for ((name, value) in Account.prefs(context).all) if (
                name.startsWith(WidgetChoice.CHOICE) && value.toString().startsWith("$key/")
            )
                edit.remove(name)
            edit.apply()
            Widgets.refreshSoon(context)
            true
        }
    }

@Composable
internal fun Accounts(
    current: Account,
    close: () -> Unit,
    add: () -> Unit,
    done: (Account?) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = current.context
    var saved by remember { mutableStateOf(emptyList<Account>()) }
    var remove by remember { mutableStateOf<Account?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { saved = withContext(Dispatchers.IO) { Account.saved(context) } }
    BackHandler { if (!busy) close() }
    fun perform(work: suspend () -> Unit) {
        busy = true
        error = 0
        scope.launch {
            try {
                work()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = R.string.auth_failed
            } finally {
                busy = false
            }
        }
    }
    Column(
        Modifier.fillMaxSize()
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            IconButton(close, enabled = !busy) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, stringResource(R.string.ed_back))
            }
            Text(
                stringResource(R.string.auth_accounts),
                style = MaterialTheme.typography.titleLarge,
            )
        }
        Spacer(Modifier.height(20.dp))
        for (account in saved.sortedByDescending { it.key == current.key }) {
            val selected = account.key == current.key
            Surface(
                Modifier.widthIn(max = 560.dp).fillMaxWidth(),
                shape = MaterialTheme.shapes.large,
                color =
                    if (selected) MaterialTheme.colorScheme.secondaryContainer
                    else MaterialTheme.colorScheme.surface,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ListItem(
                        headlineContent = { Text(account.email) },
                        supportingContent = { Text(account.url) },
                        leadingContent = {
                            Icon(
                                if (selected) Icons.Outlined.CheckCircle
                                else Icons.Outlined.AccountCircle,
                                null,
                            )
                        },
                        colors =
                            ListItemDefaults.colors(
                                containerColor = androidx.compose.ui.graphics.Color.Transparent
                            ),
                        modifier =
                            Modifier.weight(1f).clickable(enabled = !busy) {
                                if (selected) close()
                                else
                                    perform {
                                        done(
                                            withContext(Dispatchers.IO) {
                                                Account.select(context, account.key)
                                            }
                                        )
                                    }
                            },
                    )
                    if (!selected)
                        IconButton({ remove = account }, enabled = !busy) {
                            Icon(Icons.Outlined.DeleteOutline, stringResource(R.string.auth_remove))
                        }
                }
            }
        }
        if (busy) LinearProgressIndicator()
        if (error != 0) Text(stringResource(error), color = MaterialTheme.colorScheme.error)
        TextButton(add, enabled = !busy) {
            Icon(Icons.Outlined.PersonAdd, null)
            Spacer(Modifier.width(12.dp))
            Text(stringResource(R.string.auth_add))
        }
        TextButton(
            { perform { done(withContext(Dispatchers.IO) { current.signOut() }) } },
            enabled = !busy,
        ) {
            Text(stringResource(R.string.logout))
        }
    }
    remove?.let { target ->
        KeepDialog(
            title = target.email,
            message = stringResource(R.string.auth_remove_hint),
            confirm = stringResource(R.string.auth_remove),
            act = {
                perform {
                    if (target.removeLocal()) saved = saved - target
                    else error = R.string.auth_pending
                }
            },
            close = { remove = null },
        )
    }
}
