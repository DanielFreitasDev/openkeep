package dev.openkeep.android

import android.Manifest.permission.RECORD_AUDIO
import android.content.Context
import android.content.Intent
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.GetMultipleContents
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.activity.result.contract.ActivityResultContracts.TakePicture
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.core.app.ActivityCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import java.io.File
import java.io.IOException
import kotlinx.coroutines.delay

/** A recording ends by itself after this many seconds. */
private const val RECORDING_MAX = 600

/** What somebody has for a note from the camera, the pictures or the microphone of the device. */
internal sealed interface Brought {
    class Photo(val file: File) : Brought

    class Pictures(val uris: List<Uri>) : Brought

    class Recording(val file: File) : Brought
}

/** What the editor begins with when that is not the text of the note. */
internal enum class Start {
    Drawing,
    Media,
    Remind,
}

/** Goes to where things for a note are found. Whoever changes their mind there finds nothing. */
internal interface Sources {
    fun takePhoto()

    fun pickPictures()

    fun record()
}

/** Pictures from any app that has some, as many as wanted. Without a trace of it in this one. */
private class PickPictures : GetMultipleContents() {
    override fun createIntent(context: Context, input: String) =
        super.createIntent(context, input).addFlags(Intent.FLAG_ACTIVITY_NEW_DOCUMENT)
}

/**
 * Has what is [found] come to a note, and what goes wrong told among the [notices]. Whoever comes
 * back from the camera or from the pictures with [nothing] gets no word.
 */
@Composable
internal fun rememberSources(
    notices: Notices,
    inEditor: Boolean,
    nothing: () -> Unit = {},
    found: (Brought) -> Unit,
): Sources {
    val context = LocalContext.current
    val resources = LocalResources.current
    val activity = checkNotNull(LocalActivity.current)
    fun failed() = notices.show(resources.getString(R.string.ed_error), inEditor = inEditor)
    /** As in Keep this has a word only for whoever will not be asked again. */
    fun refused() {
        if (ActivityCompat.shouldShowRequestPermissionRationale(activity, RECORD_AUDIO))
            return nothing()
        notices.show(
            resources.getString(R.string.microphone_blocked),
            resources.getString(R.string.settings),
            inEditor,
        ) {
            val app = Uri.fromParts("package", context.packageName, null)
            activity.startActivity(Intent(ACTION_APPLICATION_DETAILS_SETTINGS, app))
        }
    }
    var taken by rememberSaveable { mutableStateOf("") }
    val camera =
        rememberLauncherForActivityResult(TakePicture()) { ok ->
            if (ok) return@rememberLauncherForActivityResult found(Brought.Photo(File(taken)))
            File(taken).delete()
            nothing()
        }
    val gallery =
        rememberLauncherForActivityResult(PickPictures()) { uris ->
            if (uris.isNotEmpty()) found(Brought.Pictures(uris)) else nothing()
        }
    var recording by remember { mutableStateOf<Pair<MediaRecorder, File>?>(null) }
    val microphone =
        rememberLauncherForActivityResult(RequestPermission()) { granted ->
            if (!granted) return@rememberLauncherForActivityResult refused()
            val file = File.createTempFile("memo", ".m4a", context.cacheDir)
            try {
                recording = recorderTo(context, file) to file
            } catch (_: IOException) {
                failed()
            }
        }
    fun finish() {
        val (recorder, file) = recording ?: return
        recording = null
        try {
            recorder.stop()
            found(Brought.Recording(file))
        } catch (_: RuntimeException) {
            // Nothing was recorded yet.
            failed()
        } finally {
            recorder.release()
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { finish() }
    if (recording != null) {
        var seconds by remember { mutableIntStateOf(0) }
        LaunchedEffect(recording) {
            while (seconds < RECORDING_MAX) {
                delay(1000)
                seconds++
            }
            finish()
        }
        KeepDialog(
            title = stringResource(R.string.ed_record),
            message = "%02d:%02d".format(seconds / 60, seconds % 60),
            confirm = stringResource(R.string.ed_stop),
            act = {},
            decline = null,
            close = ::finish,
        )
    }
    return object : Sources {
        override fun takePhoto() {
            val file = File.createTempFile("photo", ".jpg", context.cacheDir)
            taken = file.path
            camera.launch(context.share(file))
        }

        override fun pickPictures() = gallery.launch("image/*")

        override fun record() = microphone.launch(RECORD_AUDIO)
    }
}

/** Starts to record what the microphone hears into [file]. */
private fun recorderTo(context: Context, file: File): MediaRecorder {
    @Suppress("DEPRECATION")
    val device = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else MediaRecorder()
    return try {
        device.apply {
            setAudioSource(MediaRecorder.AudioSource.MIC)
            setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            setAudioSamplingRate(44100)
            setAudioEncodingBitRate(96000)
            setOutputFile(file)
            prepare()
            start()
        }
    } catch (e: RuntimeException) {
        device.release()
        throw IOException(e)
    }
}
