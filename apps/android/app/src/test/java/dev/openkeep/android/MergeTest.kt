package dev.openkeep.android

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The same cases as `packages/shared/src/lib/merge-text.test.ts`, whose result the server keeps.
 */
class MergeTest {
    private fun check(expected: String, base: String, theirs: String, ours: String) =
        assertEquals(expected, merge(base, theirs, ours))

    @Test
    fun changesToDifferentPlacesBothCount() {
        check(
            "<p>version AOKP conflict probe version B</p>",
            "<p>OKP conflict probe</p>",
            "<p>OKP conflict probe version B</p>",
            "<p>version AOKP conflict probe</p>",
        )
        check(
            "<p>alpha BETA</p><p>gamma DELTA</p>",
            "<p>alpha beta</p><p>gamma delta</p>",
            "<p>alpha BETA</p><p>gamma delta</p>",
            "<p>alpha beta</p><p>gamma DELTA</p>",
        )
        check("version Aoriginal version B", "original", "original version B", "version Aoriginal")
        check(
            "one three four FIVE",
            "one two three four five",
            "one three four five",
            "one two three four FIVE",
        )
        check("z a B c d", "a b c", "a B c d", "z a B c")
    }

    @Test
    fun ofTwoChangesToTheSamePlaceBothStay() {
        check(
            "<p>entirely Aentirely B</p>",
            "<p>OKP conflict probe</p>",
            "<p>entirely B</p>",
            "<p>entirely A</p>",
        )
        check("x D S", "x", "x S", "x D")
        check("deviceserver", "", "server", "device")
        // Measured with the item of a list.
        check("<p>one here there</p>", "<p>one</p>", "<p>one there</p>", "<p>one here</p>")
        check("room 1 10", "room", "room 10", "room 1")
        check("room 10 1", "room", "room 1", "room 10")
    }

    @Test
    fun whatOnlyOneSideChangedIsNoQuestion() {
        check("a c", "a b", "a b", "a c")
        check("a c", "a b", "a c", "a b")
        check("one three", "one two", "one three", "one three")
    }

    @Test
    fun oneThatHasAllOfTheOtherStandsAlone() {
        val base = "<p>zero</p>"
        for ((one, two) in
            listOf(
                "<p>zero one</p>" to "<p>zero one two</p>",
                "<p>zero</p><p>one</p>" to "<p>zero</p><p>one two</p>",
                "<p>zero</p><p>one</p>" to "<p>zero</p><p>one</p><p>two</p>",
                "<p>zero <strong>one</strong></p>" to "<p>zero <strong>one two</strong></p>",
                "<p>zero</p><p></p>" to "<p>zero</p><p>two</p>",
                "<p>zero one</p>" to "<p>big zero, not one</p><p>two</p>",
            )) {
            check(two, base, two, one)
            check(two, base, one, two)
            check(two, one, base, two)
        }
        check("old: zero one two", "new: zero", "new: zero one", "old: zero one two")
        check("old: zero one two", "new: zero", "old: zero one two", "new: zero one")
    }

    @Test
    fun whatOneSideDeletedStaysDeleted() {
        check("one three four", "one two three", "one two three four", "one three")
        check("one three four", "one two three", "one three", "one two three four")
    }

    @Test
    fun noTagAndNoEmojiIsCutInTwo() {
        check(
            "<p>a &amp; b</p><p><em>c</em> d e</p>",
            "<p>a &lt; b</p><p><strong>c</strong> d</p>",
            "<p>a &amp; b</p><p><strong>c</strong> d e</p>".replace("strong", "em"),
            "<p>a &amp; b</p><p><strong>c</strong> d</p>".replace("strong", "em"),
        )
        check(
            "a \uD83D\uDE02\uD83D\uDE01 b",
            "a \uD83D\uDE00 b",
            "a \uD83D\uDE01 b",
            "a \uD83D\uDE02 b",
        )
    }

    @Test
    fun textsWithNextToNothingInCommonBothStay() {
        fun words(name: String) = List(3000) { name + it }.joinToString(" ")
        val ours = words("d")
        val theirs = words("s")
        check(ours.dropLast(4) + theirs, words("w"), theirs, ours)
    }
}
