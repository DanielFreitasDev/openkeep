package dev.openkeep.android

import org.json.JSONObject

/** The most items a list may hold. */
internal const val ITEMS_MAX = 1000

internal var JSONObject.checked: Boolean
    get() = optBoolean("checked")
    set(on) {
        put("checked", on)
    }

/** Whether this item lies under another one. */
internal var JSONObject.under: Boolean
    get() = optInt("indent") > 0
    set(on) {
        put("indent", if (on) 1 else 0)
    }

/**
 * The items of a list and what Keep for Android does with them. An item under another belongs to
 * the last one before it that isn't, and goes where that one goes. With [apart] the checked items
 * have a section of their own, so the others are neighbors whatever lies between them.
 */
internal class Checklist(val items: MutableList<JSONObject>, private val apart: Boolean = true) {
    private fun index(id: String) = items.indexOfFirst { it.id == id }

    /** Where the items that belong to the one at [index] end. */
    private fun end(index: Int): Int {
        var end = index + 1
        if (!items[index].under) while (end < items.size && items[end].under) end++
        return end
    }

    /** The item that the one at [index] lies under, or that one itself. */
    private fun head(index: Int): Int {
        var head = index
        while (head > 0 && items[head].under) head--
        return head
    }

    /** An item and all under it. */
    fun whole(id: String) = index(id).let { items.subList(it, end(it)).toList() }

    private fun listed(index: Int) = !apart || !items[index].checked

    private fun above(index: Int) = (index - 1 downTo 0).firstOrNull(::listed)

    private fun below(index: Int) = (index until items.size).firstOrNull(::listed)

    private fun take(from: Int, to: Int): List<JSONObject> =
        items.subList(from, to).run { toList().also { clear() } }

    /** The first item of a list is never under another. */
    private fun settle() {
        items.firstOrNull()?.under = false
    }

    /** Whether an item can go under the one above it. Those under it come along. */
    fun canIndent(id: String): Boolean {
        val index = index(id)
        return index >= 0 && !items[index].under && above(index) != null
    }

    fun canOutdent(id: String) = items.getOrNull(index(id))?.under == true

    fun indent(id: String) {
        if (!canIndent(id)) return
        val index = index(id)
        val head = head(above(index)!!)
        val moved = take(index, end(index))
        moved.first().under = true
        // Checked items that nobody sees here may lie in between.
        items.addAll(end(head), moved)
    }

    /** Takes an item from under another. The ones that followed it there are now under it. */
    fun outdent(id: String) {
        items.getOrNull(index(id))?.under = false
    }

    /** Puts an item, and all under it, before [next] or last. It joins the level of [next]. */
    fun move(id: String, next: String?) {
        val index = index(id)
        if (index < 0 || next == id) return
        if (below(end(index))?.let { items[it].id } == next) return
        val moved = take(index, end(index))
        val place = if (next == null) items.size else index(next)
        if (place < 0) items.addAll(index, moved)
        else {
            moved.first().under = items.getOrNull(place)?.under == true
            items.addAll(place, moved)
        }
        settle()
    }

    fun canStep(id: String, down: Boolean): Boolean {
        val index = index(id)
        return index >= 0 && (if (down) below(end(index)) else above(index)) != null
    }

    /**
     * Moves an item one place up or down. One that has others under it goes past all of the next
     * one's as well; any other goes past a single item, and that way in under another one.
     */
    fun step(id: String, down: Boolean) {
        val index = index(id)
        if (index < 0) return
        val whole = end(index) > index + 1
        if (down) {
            val next = below(end(index)) ?: return
            move(id, below(if (whole) end(next) else next + 1)?.let { items[it].id })
        } else {
            val prior = above(index) ?: return
            move(id, items[if (whole) head(prior) else prior].id)
        }
    }

    /** Checks or unchecks an item with all under it. One under another opens that one again. */
    fun check(id: String, on: Boolean) {
        val index = index(id)
        if (index < 0) return
        for (at in index until end(index)) items[at].checked = on
        if (!on) items[head(index)].checked = false
    }

    /** Removes an item and all under it. Answers which one is there now. */
    fun remove(id: String): String? {
        val index = index(id)
        if (index < 0) return null
        take(index, end(index))
        settle()
        return (below(index) ?: above(index))?.let { items[it].id }
    }

    /** Adds [item] after another one: under it if that has others under it, or else beside it. */
    fun insert(item: JSONObject, after: String) {
        val index = index(after)
        if (index < 0) return
        item.under = items[index].under || end(index) > index + 1
        items.add(index + 1, item)
    }

    fun add(item: JSONObject, last: Boolean) {
        item.under = false
        items.add(if (last) items.size else 0, item)
        settle()
    }

    /** Takes an item away to join it to the one above, which this answers with. */
    fun join(id: String): JSONObject? {
        val index = index(id)
        val above = above(index)?.let(items::get) ?: return null
        val left = take(index, end(index)).drop(1)
        items.addAll(end(head(items.indexOf(above))), left)
        return above
    }

    /** The checked items. Before those under an unchecked one comes that one, paired with true. */
    fun checked(): List<Pair<JSONObject, Boolean>> = buildList {
        var shown = -1
        for ((index, item) in items.withIndex()) {
            if (!item.checked) continue
            val head = head(index)
            if (head != shown && !items[head].checked) {
                add(items[head] to true)
                shown = head
            }
            add(item to false)
        }
    }
}
