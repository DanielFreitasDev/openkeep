package dev.openkeep.android

import android.app.Application
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.activity.viewModels
import androidx.annotation.StringRes
import androidx.annotation.WorkerThread
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.edit
import androidx.core.view.WindowCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.withStarted
import com.google.android.material.snackbar.BaseTransientBottomBar.LENGTH_LONG
import com.google.android.material.snackbar.Snackbar
import java.io.File
import java.io.IOException
import java.net.MalformedURLException
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import kotlin.io.path.createTempDirectory
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.json.JSONObject

private const val PICTURES_SHOWN = 3
private const val RECORDING_BYTES_MAX = 20L * 1024 * 1024

/** Under this name Chrome sends what the page looks like whose address it shares. */
private const val SCREENSHOT = "share_screenshot_as_stream"

/** What another app shares, as far as a note can hold it. */
internal class Shared(
    val title: String,
    val text: String,
    val pictures: List<Uri>,
    /**
     * How much wider than high the pictures are that the dialog shows, which are the first ones.
     */
    val ratios: List<Double>,
    val recording: Uri?,
    /** What the page looks like that [text] is the address of. */
    val page: Uri?,
    val reminder: JSONObject?,
    /** What to say about the rest, which a note cannot hold. */
    @param:StringRes val objection: Int?,
) {
    /** The site, when the text is an address and nothing else. */
    val host: String? =
        try {
            URL(text).host.ifEmpty { null }
        } catch (_: MalformedURLException) {
            null
        }
}

@WorkerThread
@Suppress("DEPRECATION")
internal fun Context.shared(intent: Intent): Shared {
    val streams =
        if (intent.action == Intent.ACTION_SEND_MULTIPLE)
            intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
        else listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
    val kinds =
        streams.groupBy { stream ->
            // Only what another app hands out: a path could lead to a file of this one.
            if (stream?.scheme != ContentResolver.SCHEME_CONTENT) null
            else
                (runCatching { contentResolver.getType(stream) }.getOrNull() ?: intent.type)
                    ?.substringBefore('/')
        }
    val recording = kinds["audio"]?.last()
    val pictures = kinds["image"].orEmpty()
    val fitting = pictures.take(if (recording == null) MEDIA_MAX else MEDIA_MAX - 1)
    val title = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString().orEmpty()
    // Not every app knows the same end of a line.
    val text =
        intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.lineSequence()?.joinToString("\n").orEmpty()
    val time = intent.getLongExtra(Intent.EXTRA_TIME, 0)
    return Shared(
        title.cut(TITLE_MAX),
        text.fitting(),
        fitting,
        fitting.take(PICTURES_SHOWN).map(::pictureRatio),
        recording,
        intent.getParcelableExtra(SCREENSHOT),
        if (time == 0L) null
        else
            obj(
                "remindAt" to Instant.ofEpochMilli(time).toString(),
                "timezone" to ZoneId.systemDefault().id,
            ),
        when {
            kinds.keys.any { it != "image" && it != "audio" } ->
                if (streams.size == 1) R.string.share_unsupported
                else R.string.share_some_unsupported
            fitting.size < pictures.size -> R.string.ed_media_full
            text.fitting() != text -> R.string.ed_note_full
            title.length > TITLE_MAX -> R.string.ed_title_full
            else -> null
        },
    )
}

/** What has become of what was shared: the note, or why there is none. */
internal class Outcome(val account: Account, val note: String?, @param:StringRes val text: Int)

/** Saving goes on even if nobody waits for it any more. */
private val saving = CoroutineScope(SupervisorJob() + Dispatchers.IO)

/** What the activity knows, however often the screen is turned. */
internal class Sharing(app: Application) : AndroidViewModel(app) {
    private val context: Context
        get() = getApplication()

    lateinit var content: Shared
        private set

    val isRead
        get() = ::content.isInitialized

    /** The accounts on this device. */
    var accounts = emptyList<Account>()
        private set

    /** What there is to tell. */
    val outcome = MutableStateFlow<Outcome?>(null)
    var isSaving = false
        private set

    private var isGone = false

    /** Gets ready what the dialog cannot do without: what [intent] brings, and who can take it. */
    suspend fun read(intent: Intent) {
        KeepFonts.await(context)
        withContext(Dispatchers.IO) {
            accounts = Account.saved(context)
            content = context.shared(intent)
        }
    }

    /** The account that was last shared with, if it is still there, or else the one in use. */
    fun usual(): Account {
        val keys = listOf(Account.prefs(context).getString(USUAL, null), Account.active(context))
        return keys.firstNotNullOfOrNull { key -> accounts.find { it.key == key } }
            ?: accounts.first()
    }

    /** Makes the [note] in the [account], as long as all of [content] can be read that is in it. */
    fun save(content: Shared, account: Account, note: JSONObject) {
        isSaving = true
        if (content.reminder != null) note.put("reminder", content.reminder)
        saving.launch {
            val result =
                try {
                    add(content, account, note)
                    Outcome(account, note.id, R.string.share_saved)
                } catch (_: Exception) {
                    // The other app hands out the files, and may throw whatever it likes.
                    Outcome(account, null, R.string.share_failed)
                }
            withContext(Dispatchers.Main) {
                isSaving = false
                if (!isGone) outcome.value = result
                else if (result.note == null)
                    Toast.makeText(context, result.text, Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun add(content: Shared, account: Account, note: JSONObject) {
        val folder = createTempDirectory(context.cacheDir.toPath(), "shared").toFile()
        try {
            val pictures =
                content.pictures.mapIndexed { index, uri ->
                    File(folder, "$index").let { it to context.copyPicture(uri, it) }
                }
            val recording = content.recording?.let { copyRecording(it, File(folder, "recording")) }
            account.db.save(note)
            for ((file, type) in pictures) account.attach(note.id, file, "attachments", type)
            if (recording != null) account.attach(note.id, recording, "audio", "audio/wav")
        } finally {
            folder.deleteRecursively()
        }
        account.updateAlarm(note)
        account.announce()
        Account.prefs(context).edit { putString(USUAL, account.key) }
        if (account.key == Account.active(context)) NotesWidget.refresh(context)
    }

    private fun copyRecording(uri: Uri, file: File): File {
        val source = context.contentResolver.openInputStream(uri) ?: throw IOException()
        source.use { input -> file.outputStream().use { input.copyTo(it) } }
        if (file.length() !in 1..RECORDING_BYTES_MAX) throw IOException()
        return file
    }

    override fun onCleared() {
        isGone = true
    }

    private companion object {
        const val USUAL = "shared-with"
    }
}

/**
 * Takes what other apps share. Nothing of the activity itself shows: over the other app there is
 * only the [ShareDialog] and, once that has done its work, a snackbar.
 */
class ShareActivity : AppCompatActivity() {
    internal val sharing by viewModels<Sharing>()
    private lateinit var root: View
    private var notice: Snackbar? = null
    private var receiving: Job? = null

    /** Whether there is something to come, to do or to tell, or else the activity is at its end. */
    private val isBusy
        get() =
            receiving?.isActive == true ||
                isSigningIn ||
                sharing.isSaving ||
                sharing.outcome.value != null

    /** Whether the app's own screen is up for somebody to sign in there. */
    private var isSigningIn = false
    private val signIn =
        registerForActivityResult(StartActivityForResult()) {
            isSigningIn = false
            if (it.resultCode == RESULT_OK) receive() else finish()
        }

    private val dialog
        get() = supportFragmentManager.findFragmentByTag(DIALOG)

    override fun onCreate(savedInstanceState: Bundle?) {
        val dark = isDark
        setTheme(if (dark) R.style.ShareTheme_Dark else R.style.ShareTheme_Light)
        theme.dress(dark)
        layoutInflater.factory2 = BoardFactory
        // If the system has ended the app in the meantime, the dialog is back before anything else.
        val asked = savedInstanceState?.getBoolean(ASKED) == true
        if (asked && !sharing.isRead) runBlocking { sharing.read(intent) }
        super.onCreate(savedInstanceState?.takeUnless { asked && sharing.accounts.isEmpty() })
        WindowCompat.getInsetsController(window, window.decorView).run {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        root = View(this)
        setContentView(root)
        root.setOnTouchListener { _, _ ->
            if (!exploredByTouch()) notice?.dismiss()
            true
        }
        lifecycleScope.launch { sharing.outcome.filterNotNull().collect(::tell) }
        isSigningIn = savedInstanceState?.getBoolean(SIGNING_IN) == true
        val interrupted = savedInstanceState?.getBoolean(RECEIVING) == true
        if (interrupted || dialog == null && !isBusy) receive()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        receive()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(RECEIVING, receiving?.isActive == true)
        outState.putBoolean(ASKED, dialog != null)
        outState.putBoolean(SIGNING_IN, isSigningIn)
    }

    /** Shows what came, once there is an account that can take it. */
    private fun receive() {
        receiving?.cancel()
        receiving =
            lifecycleScope.launch {
                sharing.read(intent)
                withStarted { if (sharing.accounts.isEmpty()) askToSignIn() else ask() }
            }
    }

    private fun askToSignIn() {
        isSigningIn = true
        val page = Intent(this, MainActivity::class.java)
        signIn.launch(page.putExtra(MainActivity.SIGN_IN, true))
    }

    private fun ask() {
        sharing.content.objection?.let { Snackbar.make(root, it, LENGTH_LONG).show() }
        val change = supportFragmentManager.beginTransaction()
        // What was shared before and is not saved by now gives way.
        dialog?.let(change::remove)
        ShareDialog().show(change, DIALOG)
        supportFragmentManager.executePendingTransactions()
    }

    /** [gone] is closed. Unless another one is in its place or something is left, that was it. */
    internal fun onClosed(gone: ShareDialog) {
        // It also closes when the screen is turned, but then it comes back.
        if (!isDestroyed && dialog == gone && !isBusy) finish()
    }

    private fun tell(outcome: Outcome) {
        val bar = Snackbar.make(root, outcome.text, LENGTH_LONG)
        if (outcome.note != null) {
            setResult(RESULT_OK)
            bar.setAction(R.string.label_view) { open(outcome.account, outcome.note) }
            if (exploredByTouch()) bar.duration = NOTICE_MS
        }
        bar.addCallback(
            object : Snackbar.Callback() {
                override fun onDismissed(bar: Snackbar, event: Int) {
                    // When the screen is turned it goes as well, and the next activity shows it
                    // again.
                    if (isDestroyed || event == DISMISS_EVENT_ACTION) return
                    // By now there may be more to tell.
                    sharing.outcome.compareAndSet(outcome, null)
                    if (dialog == null && !isBusy) finish()
                }
            }
        )
        bar.show()
        notice = bar
    }

    private fun open(account: Account, note: String) {
        lifecycleScope.launch {
            withContext(Dispatchers.IO) {
                if (account.key != Account.active(applicationContext))
                    Account.select(applicationContext, account.key)
            }
            startActivity(
                noteIntent(this@ShareActivity, note)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            )
            finish()
        }
    }

    private companion object {
        const val DIALOG = "dialog"
        const val RECEIVING = "receiving"
        const val ASKED = "asked"
        const val SIGNING_IN = "signingIn"
    }
}
