package dev.openkeep.android

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.res.Resources
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

/** The note in one line, the way Keep names the task of its reminder. */
internal fun JSONObject.inOneLine(resources: Resources): String {
    val nothing = resources.getString(R.string.reminder)
    if (optBoolean("locked")) return nothing
    val title = optString("title")
    val text =
        if (optString("type") != "list") plain()
        else
            rows("items")
                .filterNot { it.optBoolean("checked") }
                .map { it.optString("text") }
                .filter(String::isNotBlank)
                .joinToString(" · ")
    val line = listOf(title, text).filter(String::isNotBlank).joinToString(" - ")
    return line.replace(Regex("\\s+"), " ").trim().cut(LINE_MAX).ifEmpty { nothing }
}

private const val LINE_MAX = 500

/**
 * Reminders. Keep leaves them to Google Calendar, which goes off to the minute for every account on
 * the device and tells again every day until somebody has seen it. So does this, by itself.
 */
internal object Alarms {
    private const val CHANNEL = "reminders"
    private const val RINGS = "rings"
    private const val SINCE = "since"
    private const val DISMISSED = "dismissed"
    private const val ID = 2
    private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    private val worker = Executors.newSingleThreadExecutor()
    private val waiting = AtomicBoolean()

    /** What came before this is an old story to the device, which has just met the account. */
    fun begin(account: Account) = account.memory.edit { putLong(SINCE, System.currentTimeMillis()) }

    /** Whether what goes off here can be seen at all. */
    fun areHeard(c: Context): Boolean {
        val notices = NotificationManagerCompat.from(c)
        val channel = notices.getNotificationChannelCompat(CHANNEL)
        return notices.areNotificationsEnabled() &&
            channel?.importance != NotificationManagerCompat.IMPORTANCE_NONE
    }

    /** Where the user can change that: the settings of the app, or of its reminders alone. */
    fun settings(c: Context): Intent {
        val app = Intent().putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName)
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled())
            return app.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        return app.setAction(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL)
    }

    /** Has [work] done where all of this happens, one after the other. */
    fun enqueue(work: () -> Unit) = worker.execute(work)

    /** Checks as soon as there is time to, once for all who ask until then. */
    fun checkSoon(c: Context) {
        if (!waiting.getAndSet(true))
            enqueue {
                waiting.set(false)
                check(c)
            }
    }

    /**
     * Tells of all that has gone off, in whatever account, takes back what no longer stands and has
     * the device wake up for the next one. After a [restart] all that was told has to be again.
     */
    @Synchronized
    fun check(c: Context, restart: Boolean = false) {
        val notices = NotificationManagerCompat.from(c)
        notices.createNotificationChannel(
            NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH)
                .setName(c.getString(R.string.reminders))
                .build()
        )
        val now = System.currentTimeMillis()
        val standing = HashSet<String>()
        val ahead = mutableListOf<Long>()
        for (account in Account.saved(c)) {
            // Asked for before anything goes off: it begins now if an earlier version kept none.
            val since = account.since()
            val before = account.rings()
            val after = mutableMapOf<String, Ring>()
            for (note in account.db.reminded()) {
                val old = before[note.id]
                val due =
                    note.ringing(Instant.ofEpochMilli(now), old?.at?.let(Instant::ofEpochMilli))
                        ?: continue
                due.next?.let { ahead += it.toEpochMilli() }
                val ring = old.at(now, due)?.takeIf { it.at > since } ?: continue
                after[note.id] = ring
                if (ring.seen) continue
                ring.again?.let { ahead += it }
                standing += account.tag(note.id, ring)
                if (ring != old || restart) account.tell(note, ring, quietly = ring == old)
            }
            if (after != before) account.keep(after)
        }
        for (shown in notices.activeNotifications) {
            if (shown.id == ID && shown.tag !in standing) notices.cancel(shown.tag, ID)
        }
        c.wake(ahead.minOrNull())
    }

    /** Somebody has seen the reminder of [note]. It keeps quiet until it goes off the next time. */
    @Synchronized
    fun seen(account: Account, note: String) {
        val rings = account.rings()
        val ring = rings[note] ?: return
        account.keep(rings + (note to ring.copy(seen = true)))
        NotificationManagerCompat.from(account.context).cancel(account.tag(note, ring), ID)
        val dismissed = account.memory.getStringSet(DISMISSED, emptySet()).orEmpty()
        account.memory.edit { putStringSet(DISMISSED, dismissed + note) }
        schedule(account.context)
    }

    /** Has [send] tell the server which reminders were seen here, so that it does not go on. */
    fun dismissed(account: Account, send: (String) -> Unit) {
        for (note in account.memory.getStringSet(DISMISSED, emptySet()).orEmpty()) {
            send(note)
            val left = account.memory.getStringSet(DISMISSED, emptySet()).orEmpty() - note
            account.memory.edit { putStringSet(DISMISSED, left) }
        }
    }

    private fun Account.since(): Long {
        if (!memory.contains(SINCE)) begin(this)
        return memory.getLong(SINCE, 0)
    }

    private fun Account.tag(note: String, ring: Ring) = "$key/$note/${ring.at}"

    private fun Account.rings(): Map<String, Ring> {
        val saved = JSONObject(memory.getString(RINGS, null) ?: return emptyMap())
        return saved.keys().asSequence().associateWith { note ->
            saved.getJSONObject(note).run {
                Ring(getLong("at"), getLong("told"), getBoolean("seen"))
            }
        }
    }

    private fun Account.keep(rings: Map<String, Ring>) {
        val data = JSONObject()
        for ((note, ring) in rings) {
            data.put(note, obj("at" to ring.at, "told" to ring.told, "seen" to ring.seen))
        }
        memory.edit { putString(RINGS, data.toString()) }
    }

    @SuppressLint("MissingPermission") // Without it the system says nothing, as somebody wished.
    private fun Account.tell(note: JSONObject, ring: Ring, quietly: Boolean) {
        val resources = context.resources
        fun open(remind: Boolean) =
            PendingIntent.getActivity(context, 0, noteIntent(context, note.id, key, remind), FLAGS)
        fun report(what: String) =
            PendingIntent.getBroadcast(
                context,
                0,
                Intent(context, ReminderReceiver::class.java)
                    .setAction(what)
                    .setData(noteIntent(context, note.id, key).data),
                FLAGS,
            )
        val done = resources.getString(R.string.mark_completed)
        val again = resources.getString(R.string.reschedule)
        val notice =
            NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.notebook_small)
                .setContentTitle(note.inOneLine(resources))
                .setSubText(email)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(open(remind = false))
                .setDeleteIntent(report(ReminderReceiver.SEEN))
                .addAction(0, done, report(ReminderReceiver.DONE))
                .addAction(0, again, open(remind = true))
                .setOnlyAlertOnce(true)
                .setSilent(quietly)
                .setAutoCancel(true)
                .build()
        NotificationManagerCompat.from(context).notify(tag(note.id, ring), ID, notice)
    }

    private fun Context.wake(time: Long?) {
        val alarms = getSystemService(AlarmManager::class.java)
        val alarm =
            PendingIntent.getBroadcast(this, 0, Intent(this, ReminderReceiver::class.java), FLAGS)
        when {
            time == null -> alarms.cancel(alarm)
            Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms() ->
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm)
            else -> alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, alarm)
        }
    }
}

/** The key of the account whose note this address leads to, if it says so. */
internal val Uri.account
    get() = if (isHierarchical) getQueryParameter("account") else null

/** Hears of the time for a reminder, of a restart, and of what somebody did about a reminder. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        val context = c.applicationContext
        val waiting = goAsync()
        Alarms.enqueue {
            try {
                val note = intent.data?.lastPathSegment
                val account =
                    if (note == null) null
                    else Account.saved(context).find { it.key == intent.data?.account }
                if (note != null && account != null) {
                    if (intent.action == DONE) account.complete(note)
                    else Alarms.seen(account, note)
                }
                Alarms.check(context, restart = intent.action in restarts)
            } finally {
                waiting.finish()
            }
        }
    }

    private fun Account.complete(id: String) {
        val note = db.reminded().find { it.id == id } ?: return
        save(note.cloneNote().put("reminder", note.reminder()!!.completed()), note)
        announce()
    }

    companion object {
        const val SEEN = "dev.openkeep.SEEN"
        const val DONE = "dev.openkeep.DONE"
        private val restarts =
            setOf(Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED)
    }
}
