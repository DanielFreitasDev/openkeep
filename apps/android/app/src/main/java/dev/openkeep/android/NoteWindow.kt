package dev.openkeep.android

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import kotlinx.coroutines.channels.Channel

/**
 * One of the app's windows, with the open [note] in it if there is one. As in Keep a note is open
 * in no more than one of them, and in none once the board of any has put it away.
 */
internal class NoteWindow(
    private val activity: ComponentActivity,
    private val note: () -> String?,
    /** The same note, once the other windows had to close it. */
    private val claimed: () -> String?,
    /** Says that another window had to close this note. */
    private val tell: (String) -> Unit,
    private val close: () -> Unit,
) {
    /** Tells that another window has saved something. */
    val news = Channel<Unit>(Channel.CONFLATED)

    private val visible
        get() = activity.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)

    fun enter() {
        all += this
    }

    fun leave() {
        all -= this
    }

    /** Has the note [id] open in this window only. */
    fun take(id: String) {
        if (claim(setOf(id))) tell(id)
    }

    /**
     * Whether the note [id] went to another window while this one was being made anew. That one had
     * nobody to ask for it.
     */
    fun hasLost(id: String): Boolean {
        val other = all.find { it !== this && it.claimed() == id } ?: return false
        other.tell(id)
        return true
    }

    /** Has the other windows close the notes [ids]. Answers whether any was open in one. */
    fun claim(ids: Set<String>): Boolean {
        val others = all.filter { it !== this && it.note() in ids }
        others.forEach(NoteWindow::yield)
        return others.isNotEmpty()
    }

    /** Closes the note. A window that nobody sees goes with it. */
    private fun yield() {
        if (visible) return close()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S_V2) return activity.finishAndRemoveTask()
        val tasks = activity.getSystemService(ActivityManager::class.java).appTasks
        val task = tasks.mapNotNull { it.taskInfo }.find { it.taskId == activity.taskId }
        when {
            task == null || !task.isVisible -> activity.finishAndRemoveTask()
            task.topActivity == activity.componentName -> activity.finish()
            // The note is under another screen, such as that of its pictures.
            else -> {
                close()
                activity.startActivity(
                    Intent(activity, activity.javaClass)
                        .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                )
            }
        }
    }

    companion object {
        private val all = mutableListOf<NoteWindow>()

        /**
         * Has the windows on screen show what has been saved, but for that of [writer], which
         * knows.
         */
        fun renew(writer: Context) =
            all.filter { it.activity !== writer && it.visible }.forEach { it.news.trySend(Unit) }
    }
}
