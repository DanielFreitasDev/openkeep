package dev.openkeep.android

import android.Manifest.permission.POST_NOTIFICATIONS
import android.annotation.SuppressLint
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.os.Build
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.edit
import java.time.Instant
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** When the app last asked the user to let it show its reminders as it was opened. */
private const val URGED = "notices_urged"
private val WEEK = TimeUnit.DAYS.toMillis(7)

/**
 * What has the user let the app show its reminders, for when there is a new one. As in the
 * reference, the app also asks for it once a week when it is opened and one of the [notes], which
 * are null until they are there, has a reminder that nobody would hear of.
 */
@SuppressLint("InlinedApi") // The compat classes know what to say before there was the permission.
@Composable
internal fun rememberReminderPermit(notes: List<JSONObject>?): () -> Unit {
    val activity = checkNotNull(LocalActivity.current)
    var urging by rememberSaveable { mutableStateOf(false) }
    var refused by rememberSaveable { mutableStateOf(false) }
    // The system asks the user twice at most. From then on it says no by itself, which shows only
    // in that it has the user turn down nothing.
    var turnedDown by rememberSaveable { mutableStateOf(false) }
    fun isTurnedDown() =
        ActivityCompat.shouldShowRequestPermissionRationale(activity, POST_NOTIFICATIONS)
    val system =
        rememberLauncherForActivityResult(RequestPermission()) { granted ->
            refused = !granted && !turnedDown && !isTurnedDown()
        }
    LaunchedEffect(notes != null) {
        val now = Instant.now()
        val expects = notes.orEmpty().any { it.ringing(now)?.next != null }
        if (!expects || Alarms.areHeard(activity)) return@LaunchedEffect
        val prefs = Account.prefs(activity)
        if (now.toEpochMilli() - prefs.getLong(URGED, 0) < WEEK) return@LaunchedEffect
        prefs.edit { putLong(URGED, now.toEpochMilli()) }
        urging = true
    }
    if (urging || refused)
        KeepDialog(
            title = stringResource(if (urging) R.string.urge_title else R.string.refused_title),
            message =
                stringResource(if (urging) R.string.urge_message else R.string.refused_message),
            confirm = stringResource(R.string.update_settings),
            act = { activity.startActivity(Alarms.settings(activity)) },
            close = {
                urging = false
                refused = false
            },
        )
    return {
        val granted = ContextCompat.checkSelfPermission(activity, POST_NOTIFICATIONS)
        when {
            Alarms.areHeard(activity) -> Unit
            Build.VERSION.SDK_INT >= 33 && granted != PERMISSION_GRANTED -> {
                turnedDown = isTurnedDown()
                system.launch(POST_NOTIFICATIONS)
            }
            else -> refused = true
        }
    }
}
