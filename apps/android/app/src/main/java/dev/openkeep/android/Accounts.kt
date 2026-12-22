package dev.openkeep.android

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
import java.io.File
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.withLock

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
                    db.uploads().isNotEmpty()
            )
                return@withLock false
            db.close()
            logout()
            context.deleteDatabase("notes-$key.db")
            context.deleteSharedPreferences(key)
            File(context.filesDir, key).deleteRecursively()
            val edit = Account.prefs(context).edit()
            for ((name, value) in Account.prefs(context).all) if (
                name.startsWith("widget-") && value.toString().startsWith("$key/")
            )
                edit.remove(name)
            edit.apply()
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
        KeepAlertDialog(
            onDismissRequest = { remove = null },
            title = { Text(target.email) },
            text = { Text(stringResource(R.string.auth_remove_hint)) },
            confirmButton = {
                DialogButton({
                    remove = null
                    perform {
                        if (target.removeLocal()) saved = saved - target
                        else error = R.string.auth_pending
                    }
                }) {
                    Text(stringResource(R.string.auth_remove))
                }
            },
            dismissButton = {
                DialogButton({ remove = null }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
}
