package dev.openkeep.android

import org.json.JSONObject

/** Where a new note was put here. It stays there until the server says where it has it. */
internal const val MADE_AT = "madeAt"

private const val DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

private val JSONObject.position
    get() = optString("position")

/** The order that the reader gave the notes. Only the id tells those apart that share a place. */
internal val byPosition = compareBy<JSONObject>({ it.position }, { it.id })

/**
 * The place above [first], or the one in the middle if there is none. Keep in lockstep with
 * `positionBefore` in packages/shared/src/lib/fractional.ts. A place is a whole number and maybe a
 * fraction. The letter that it begins with tells how many digits the number has: one after `a`, two
 * after `b`, and the same below zero after `Z` and `Y`.
 */
internal fun positionBefore(first: String?): String {
    val letter = first?.firstOrNull() ?: return "a0"
    val length = 2 + if (letter >= 'a') letter - 'a' else 'Z' - letter
    if (first.length > length) return first.take(length)
    val last = (length - 1 downTo 1).find { first[it] != '0' }
    val start =
        when {
            last != null -> first.take(last) + DIGITS[DIGITS.indexOf(first[last]) - 1]
            letter == 'a' -> "Zz"
            letter > 'a' -> return (letter - 1).toString().padEnd(length - 1, 'z')
            else -> return (letter - 1).toString().padEnd(length + 1, 'z')
        }
    return start.padEnd(length, 'z')
}

/**
 * The place above all of these notes. One that has none yet gets it from the server, and will be
 * above the others by then.
 */
internal fun List<JSONObject>.top(): String {
    val (placed, others) = partition { it.has("position") }
    return others.fold(positionBefore(placed.minOfOrNull { it.position })) { top, _ ->
        positionBefore(top)
    }
}

/**
 * Puts this new note above [others], as the server will once it hears of the note. Without any
 * others, which may just not have been read yet, it is above them all in any case.
 */
internal fun JSONObject.placeAbove(others: List<JSONObject>): JSONObject {
    if (others.isEmpty()) return this
    val top = others.top()
    return put("position", top).put(MADE_AT, top)
}
