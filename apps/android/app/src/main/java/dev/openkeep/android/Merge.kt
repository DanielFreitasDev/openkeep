package dev.openkeep.android

/** What a change never splits: a tag, an entity, a word, white space, or any other character. */
private val token = Regex("""<[^>]*>|&[#a-zA-Z0-9]+;|[\p{L}\p{N}_]+|[\s\p{Z}]+|[\s\S]""")

/** Beyond this many pairs of words the search for what stayed gives way to "all of it changed". */
private const val PAIRS_MAX = 4_000_000L

/** The characters [from] to [to] of a text, which one side has replaced with [words]. */
private class Rewrite(val from: Int, val to: Int, val words: String, val ours: Boolean)

/**
 * What two devices have made of [base]. As in the reference, changes to different places both
 * count, and of two to the same place both stay, [ours] first. Only if one of them has all that the
 * other has, it stands alone. The server does the same with the title and the text of a note.
 */
internal fun merge(base: String, theirs: String, ours: String): String {
    if (ours == base || ours == theirs) return theirs
    if (theirs == base) return ours
    // Neither has taken anything out: whoever has it all has gone on with what the other wrote.
    if (theirs.holds(base) && ours.holds(base)) {
        if (theirs.holds(ours)) return theirs
        if (ours.holds(theirs)) return ours
    }
    val edits =
        (edits(base, theirs, false) + edits(base, ours, true)).sortedWith(
            compareBy(Rewrite::from, Rewrite::to)
        )
    return buildString {
        var at = 0
        var i = 0
        while (i < edits.size) {
            val from = edits[i].from
            var to = edits[i].to
            val first = i
            while (++i < edits.size && edits[i].from <= to) to = maxOf(to, edits[i].to)
            append(base, at, from)
            /** What one side has between the two places. */
            fun side(ours: Boolean) = buildString {
                var next = from
                for (edit in edits.subList(first, i)) if (edit.ours == ours) {
                    append(base, next, edit.from).append(edit.words)
                    next = edit.to
                }
                append(base, next, to)
            }
            val sides = edits.subList(first, i).map { it.ours }.distinct()
            val there = side(false)
            val here = side(true)
            append(
                when {
                    sides.size == 1 -> if (sides[0]) here else there
                    there.holds(here) -> there
                    here.holds(there) -> here
                    else -> here + there
                }
            )
            at = to
        }
        append(base, at, base.length)
    }
}

private fun String.tokens() = token.findAll(this).map { it.value }.toList()

/** Whether this text has all the words of [other], in the same order. */
private fun String.holds(other: String): Boolean {
    val words = other.tokens()
    var found = 0
    for (word in tokens()) if (word == words.getOrNull(found)) found++
    return found == words.size
}

/** How [next] differs from [base]: found word by word, then cut down to the characters. */
private fun edits(base: String, next: String, ours: Boolean): List<Rewrite> {
    val a = base.tokens()
    val b = next.tokens()
    val found = mutableListOf<IntArray>()
    val head = a.zip(b).takeWhile { (one, other) -> one == other }.size
    val tail =
        a.drop(head)
            .asReversed()
            .zip(b.drop(head).asReversed())
            .takeWhile { (one, other) -> one == other }
            .size
    val rows = a.size - head - tail
    val columns = b.size - head - tail
    if (rows.toLong() * columns > PAIRS_MAX)
        found.add(intArrayOf(head, head + rows, head, head + columns))
    else {
        // How many words the rest of both still has in common from here on.
        val common = Array(rows + 1) { IntArray(columns + 1) }
        for (i in rows - 1 downTo 0) for (j in columns - 1 downTo 0) common[i][j] =
            if (a[head + i] == b[head + j]) common[i + 1][j + 1] + 1
            else maxOf(common[i + 1][j], common[i][j + 1])
        var i = 0
        var j = 0
        fun same() = i < rows && j < columns && a[head + i] == b[head + j]
        while (i < rows || j < columns) {
            if (same()) {
                i++
                j++
                continue
            }
            val start = intArrayOf(i, j)
            while (!same() && (i < rows || j < columns)) if (
                j == columns || i < rows && common[i + 1][j] >= common[i][j + 1]
            )
                i++
            else j++
            // White space left between two changes is nothing that somebody meant to keep.
            val last = found.lastOrNull()
            if (last != null && (last[1] until head + start[0]).all { a[it].isBlank() }) {
                last[1] = head + i
                last[3] = head + j
            } else found.add(intArrayOf(head + start[0], head + i, head + start[1], head + j))
        }
    }
    val before = a.runningFold(0) { at, word -> at + word.length }
    val after = b.runningFold(0) { at, word -> at + word.length }
    return found.map { (a0, a1, b0, b1) ->
        var from = before[a0]
        var to = before[a1]
        var start = after[b0]
        var end = after[b1]
        while (from < to && start < end && base[from] == next[start] && base[from].stands("<&")) {
            from++
            start++
        }
        while (
            to > from && end > start && base[to - 1] == next[end - 1] && base[to - 1].stands(">;")
        ) {
            to--
            end--
        }
        Rewrite(from, to, next.substring(start, end), ours)
    }
}

/** Whether a change may begin or end next to this character: not within a tag or an emoji. */
private fun Char.stands(marks: String) = this !in marks && !isSurrogate()
