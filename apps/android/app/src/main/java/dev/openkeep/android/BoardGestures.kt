package dev.openkeep.android

import android.graphics.Rect
import android.view.View
import android.view.ViewPropertyAnimator
import androidx.recyclerview.widget.DefaultItemAnimator
import androidx.recyclerview.widget.ItemTouchHelper
import androidx.recyclerview.widget.RecyclerView
import org.json.JSONObject

/*
 * What a finger does to the cards, with the numbers of Keep's own classes. The library does the
 * rest: ItemTouchHelper drags and DefaultItemAnimator moves the cards out of the way.
 */

/** Half the gap on each side of a card and a whole one under it. */
internal class BoardSpacing(private val gap: Int) : RecyclerView.ItemDecoration() {
    override fun getItemOffsets(
        outRect: Rect,
        view: View,
        parent: RecyclerView,
        state: RecyclerView.State,
    ) = outRect.set(gap / 2, 0, gap / 2, gap)
}

internal class BoardAnimator : DefaultItemAnimator() {
    override fun onAddStarting(item: RecyclerView.ViewHolder) = settling(item, true)

    override fun onAddFinished(item: RecyclerView.ViewHolder) = settling(item, false)

    override fun onMoveStarting(item: RecyclerView.ViewHolder) = settling(item, true)

    override fun onMoveFinished(item: RecyclerView.ViewHolder) = settling(item, false)

    private fun settling(item: RecyclerView.ViewHolder, on: Boolean) {
        if (item is NoteHolder) item.settling = on
    }
}

/** Swipes the card of a note away, which archives it where notes can be archived. */
internal class CardSwipe(private val pane: BoardPane, private val holder: NoteHolder) :
    Swipe(holder.card, pane.tracker) {
    private lateinit var note: JSONObject

    override fun listens() = !pane.selecting && !holder.settling

    override fun touched() = pane.archives(holder.note)

    override fun began() {
        pane.pullable = false
    }

    override fun leaving(motion: ViewPropertyAnimator) {
        pane.leaving?.cancel()
        note = holder.note
        pane.leaving = motion
    }

    override fun left() {
        pane.leaving = null
        pane.swept(note)
    }
}

/** Drags a held card to another place among the cards of its own section. */
internal class CardDrag(private val pane: BoardPane) : ItemTouchHelper.Callback() {
    private var held: NoteHolder? = null

    override fun isLongPressDragEnabled() = false

    override fun isItemViewSwipeEnabled() = false

    override fun onSwiped(holder: RecyclerView.ViewHolder, direction: Int) = Unit

    override fun getMovementFlags(list: RecyclerView, holder: RecyclerView.ViewHolder) =
        makeMovementFlags(
            ItemTouchHelper.UP or
                ItemTouchHelper.DOWN or
                ItemTouchHelper.START or
                ItemTouchHelper.END,
            0,
        )

    override fun onSelectedChanged(holder: RecyclerView.ViewHolder?, state: Int) {
        super.onSelectedChanged(holder, state)
        if (holder is NoteHolder && state == ItemTouchHelper.ACTION_STATE_DRAG) {
            held = holder
            pane.lift(holder)
        } else if (state == ItemTouchHelper.ACTION_STATE_IDLE) {
            held?.card?.cardElevation = 0f
            held = null
        }
    }

    override fun onMove(
        list: RecyclerView,
        holder: RecyclerView.ViewHolder,
        target: RecyclerView.ViewHolder,
    ) = holder is NoteHolder && target is NoteHolder && pane.move(holder, target)

    override fun clearView(list: RecyclerView, holder: RecyclerView.ViewHolder) {
        super.clearView(list, holder)
        if (holder is NoteHolder) pane.drop(holder)
    }
}

/** The ids of the notes that share a section with the one at [index]. */
internal fun List<BoardRow>.sectionAt(index: Int): List<String> {
    val heading = (index downTo 0).firstOrNull { this[it] !is BoardRow.Note } ?: -1
    return drop(heading + 1).takeWhile { it is BoardRow.Note }.map { it.key }
}
