package dev.openkeep.android

import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import java.io.File
import java.io.IOException

/** Plays the recordings of a note, one at a time. [failed] hears of one that does not play. */
internal class VoicePlayer(private val failed: () -> Unit) {
    private val handler = Handler(Looper.getMainLooper())
    private var player: MediaPlayer? = null
    private var ready = false

    /** The recording that plays or pauses. */
    var id: String? = null
        private set

    var playing = false
        private set

    /** The recordings that were started at least once. */
    val heard = mutableSetOf<String>()

    /** How much of it was heard, out of 100. */
    var progress = 0
        private set

    /** Hears whenever any of the above is different. */
    var changed: () -> Unit = {}

    private val tick =
        object : Runnable {
            override fun run() {
                val player = player ?: return
                progress = player.currentPosition * 100 / maxOf(1, player.duration)
                changed()
                handler.postDelayed(this, TICK_MS)
            }
        }

    /** Starts [target], or pauses it and goes on with it. */
    fun toggle(target: String, file: File) {
        if (target != id) return start(target, file)
        val player = player?.takeIf { ready } ?: return
        if (playing) player.pause() else player.start()
        follow(!playing)
    }

    private fun start(target: String, file: File) {
        release()
        id = target
        heard += target
        val next = MediaPlayer()
        player = next
        next.setOnCompletionListener { release() }
        next.setOnErrorListener { _, _, _ ->
            release()
            failed()
            true
        }
        next.setOnPreparedListener {
            ready = true
            it.start()
            follow(true)
        }
        try {
            next.setDataSource(file.path)
            next.prepareAsync()
        } catch (_: IOException) {
            release()
            failed()
        }
    }

    private fun follow(on: Boolean) {
        playing = on
        handler.removeCallbacks(tick)
        if (on) handler.post(tick) else changed()
    }

    fun release() {
        handler.removeCallbacks(tick)
        player?.release()
        player = null
        ready = false
        playing = false
        progress = 0
        id = null
        changed()
    }

    companion object {
        private const val TICK_MS = 200L

        /** How long a recording is, in whole seconds as Keep counts them: the last one is full. */
        fun seconds(file: File): Int {
            val reader = MediaMetadataRetriever()
            return try {
                reader.setDataSource(file.path)
                val length = reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ((length?.toLongOrNull() ?: 0) + 999).div(1000).toInt()
            } catch (_: RuntimeException) {
                0
            } finally {
                reader.release()
            }
        }
    }
}
