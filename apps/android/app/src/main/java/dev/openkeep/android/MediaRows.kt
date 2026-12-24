package dev.openkeep.android

import android.content.res.ColorStateList
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.LayoutRes
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import com.google.android.material.progressindicator.LinearProgressIndicator
import org.json.JSONObject

/** The pictures over an open note. */
internal class ImagesRow(private val screen: EditorView, private val images: List<JSONObject>) :
    RowList.Row("images") {
    override fun create(parent: ViewGroup) =
        EditorImages(parent.context).apply {
            val side = context.pixels(20f)
            updatePadding(left = side, right = side)
        }

    override fun bind(view: View) =
        (view as EditorImages).show(
            images,
            screen.media,
            screen.page.reading,
            blankPicture(screen.look.dark),
        )
}

/** What an open note holds of one kind, each in a tile in the color of the note's chips. */
internal abstract class TilesRow(
    key: String,
    protected val screen: EditorView,
    @param:LayoutRes private val layout: Int,
    private val entries: List<JSONObject>,
) : RowList.Row(key) {
    override fun create(parent: ViewGroup): View =
        LinearLayout(parent.context).apply {
            orientation = LinearLayout.VERTICAL
            updatePadding(bottom = context.pixels(8f))
        }

    override fun bind(view: View) {
        val column = view as LinearLayout
        while (column.childCount > entries.size) column.removeViewAt(column.childCount - 1)
        while (column.childCount < entries.size) LayoutInflater.from(column.context)
            .inflate(layout, column)
        val dark = screen.look.dark
        val colors = ChipColors(screen.look, screen.draft.current, dark)
        entries.forEachIndexed { index, entry -> bind(column.getChildAt(index), entry, colors) }
    }

    protected abstract fun bind(view: View, entry: JSONObject, colors: ChipColors)

    /** Puts a tile in the colors of the note, and has its last button take away the [entry]. */
    protected fun dress(tile: View, remove: ImageView, entry: JSONObject, colors: ChipColors) {
        tile.background.mutate().setTint(colors.fill)
        remove.imageTintList = ColorStateList.valueOf(colors.ink)
        remove.isVisible = screen.editable
        remove.setOnClickListener { screen.media.askToRemove(entry.id) }
    }
}

/** The recordings of an open note, of which one can play at a time. */
internal class VoiceRow(screen: EditorView, recordings: List<JSONObject>) :
    TilesRow("voice", screen, R.layout.editor_voice, recordings) {
    override fun bind(view: View) {
        super.bind(view)
        screen.media.player.changed = { super.bind(view) }
    }

    override fun clear(view: View) {
        screen.media.player.changed = {}
    }

    override fun bind(view: View, entry: JSONObject, colors: ChipColors) {
        val context = view.context
        val player = screen.media.player
        val active = player.id == entry.id
        val playing = active && player.playing
        val ink = ColorStateList.valueOf(colors.ink)
        dress(
            view.findViewById(R.id.editor_voice),
            view.findViewById(R.id.editor_voice_remove),
            entry,
            colors,
        )
        view.findViewById<ImageView>(R.id.editor_voice_play).run {
            imageTintList = ink
            setImageResource(
                when {
                    playing -> R.drawable.editor_pause
                    // Keep's sign for it is another one from then on.
                    entry.id in player.heard -> R.drawable.editor_play_again
                    else -> R.drawable.editor_play
                }
            )
            contentDescription =
                context.getString(if (playing) R.string.ed_pause else R.string.ed_play)
            setOnClickListener { player.toggle(entry.id, screen.media.file(entry)) }
        }
        view.findViewById<LinearProgressIndicator>(R.id.editor_voice_progress).progress =
            if (active) player.progress else 0
        view.findViewById<TextView>(R.id.editor_voice_length).run {
            val seconds = screen.page.lengths[entry.id] ?: 0
            setTextColor(ink)
            text = "%d:%02d".format(seconds / 60, seconds % 60)
            contentDescription =
                context.getString(
                    R.string.ed_voice_length,
                    resources.getQuantityString(R.plurals.ed_minutes, seconds / 60, seconds / 60),
                    resources.getQuantityString(R.plurals.ed_seconds, seconds % 60, seconds % 60),
                )
        }
        view.findViewById<TextView>(R.id.editor_voice_text).run {
            isVisible = !entry.isNull("text")
            text = entry.optString("text")
        }
    }
}

/** The files of an open note, which another app opens. */
internal class FilesRow(screen: EditorView, files: List<JSONObject>) :
    TilesRow("files", screen, R.layout.editor_file, files) {
    override fun bind(view: View, entry: JSONObject, colors: ChipColors) {
        val tile = view.findViewById<View>(R.id.editor_file)
        dress(tile, view.findViewById(R.id.editor_file_remove), entry, colors)
        tile.setOnClickListener { screen.media.openFile(it.context, entry) }
        view.findViewById<ImageView>(R.id.editor_file_icon).run {
            val waiting = entry.optBoolean("pending")
            setImageResource(if (waiting) R.drawable.editor_waiting else R.drawable.editor_file)
            imageTintList = ColorStateList.valueOf(colors.ink)
        }
        view.findViewById<TextView>(R.id.editor_file_name).run {
            text = entry.optString("filename")
            setTextColor(colors.ink)
        }
    }
}
