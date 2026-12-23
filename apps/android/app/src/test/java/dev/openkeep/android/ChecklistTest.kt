package dev.openkeep.android

import org.junit.Assert.*
import org.junit.Test

/** Every result here was read off Keep 5.26 on a device, with the same list. */
class ChecklistTest {
    /** Reads a list such as "a b> cx": b is under a, c is checked. */
    private fun list(words: String, apart: Boolean = true) =
        Checklist(
            words
                .split(' ')
                .map { word ->
                    val name = word.trimEnd('>', 'x')
                    obj(
                        "id" to name,
                        "text" to name,
                        "indent" to if ('>' in word) 1 else 0,
                        "checked" to word.endsWith('x'),
                    )
                }
                .toMutableList(),
            apart,
        )

    private fun Checklist.words() =
        items.joinToString(" ") { item ->
            item.getString("text") + (if (item.under) ">" else "") + if (item.checked) "x" else ""
        }

    private fun after(words: String = "a b> c> d e> f", change: Checklist.() -> Unit) =
        list(words).apply(change).words()

    @Test
    fun aMovedItemTakesThoseUnderItAlongAndJoinsTheLevelOfTheNext() {
        assertEquals("a b> f> c> d e>", after { move("f", "c") })
        assertEquals("a b> d> e> c> f", after { move("d", "c") })
        assertEquals("d e> f a b> c>", after { move("a", null) })
        assertEquals("a b> d e> f c", after { move("c", null) })
        assertEquals("c a b> d e> f", after { move("c", "a") })
        assertEquals("a c> b d e> f", after { move("b", "d") })
        assertEquals("a b> c> e d f", after { move("e", "d") })
        assertEquals("a f> b> c> d e>", after { move("f", "b") })
    }

    @Test
    fun anItemPutBackInItsPlaceKeepsItsLevel() {
        assertEquals("a b> c> d e> f", after { move("c", "d") })
        assertEquals("a b> c>x d", after("a b> c>x d") { move("b", "d") })
        assertEquals("a b>", after("a b>") { move("b", null) })
    }

    @Test
    fun aStepGoesPastOneItemOrWithOthersUnderItPastAllOfTheNext() {
        fun down(id: String) = after { step(id, down = true) }
        fun up(id: String) = after { step(id, down = false) }
        assertEquals("d e> a b> c> f", down("a"))
        assertEquals("a c> b d e> f", down("b"))
        assertEquals("a b> d c> e> f", down("c"))
        assertEquals("a b> c> f d e>", down("d"))
        assertEquals("a b> c> d f e", down("e"))
        assertEquals("a b> c> d e> f", down("f"))
        assertEquals("a b> c> d e> f", up("a"))
        assertEquals("b a c> d e> f", up("b"))
        assertEquals("a c> b> d e> f", up("c"))
        assertEquals("d e> a b> c> f", up("d"))
        assertEquals("a b> c> e d f", up("e"))
        assertEquals("a b> c> d f> e>", up("f"))
    }

    @Test
    fun aStepIsOnOfferWhereThereIsSomewhereToGo() {
        fun steps(words: String, id: String) =
            list(words).run { canStep(id, down = false) to canStep(id, down = true) }
        assertEquals(false to true, steps("a b> c", "a"))
        assertEquals(true to true, steps("a b> c", "b"))
        assertEquals(true to false, steps("a b> c", "c"))
        assertEquals("all below lie under it", false to false, steps("a b> c>", "a"))
        assertEquals("the rest is in another section", false to false, steps("ax b cx", "b"))
        assertEquals(false to false, steps("a", "nowhere"))
    }

    @Test
    fun anItemGoesWithAllUnderIt() {
        fun whole(id: String) = list("a b> c>x d").whole(id).map { it.id }
        assertEquals(listOf("a", "b", "c"), whole("a"))
        assertEquals(listOf("b"), whole("b"))
        assertEquals(listOf("d"), whole("d"))
    }

    @Test
    fun checkedItemsOutOfSightStayWithTheirOwn() {
        assertEquals("d a b> c>x", after("a b> c>x d") { move("a", null) })
        assertEquals("a c>x d b", after("a b> c>x d") { move("b", null) })
        assertEquals("a b> d> cx", after("a b> cx d") { indent("d") })
        assertEquals("a b> z>x e> f", after("a b> z>x d e> f") { join("d") })
    }

    @Test
    fun anItemGoesUnderTheOneAboveWithItsOwn() {
        assertEquals("a b> c> d> e> f", after { indent("d") })
        assertEquals("a b> c> d e> f>", after { indent("f") })
        val list = list("a b> c")
        assertFalse(list.canIndent("a"))
        assertFalse(list.canIndent("b"))
        assertTrue(list.canIndent("c"))
        assertFalse(list("ax b").canIndent("b"))
        assertTrue(list("ax b", apart = false).canIndent("b"))
    }

    @Test
    fun anItemComesOutWithThoseThatFollowedIt() {
        assertEquals("a b c> d e> f", after { outdent("b") })
        assertTrue(list("a b>").canOutdent("b"))
        assertFalse(list("a b>").canOutdent("a"))
    }

    @Test
    fun checkingGoesDownAndUncheckingGoesUpAsWell() {
        assertEquals("ax b>x c>x d e> f", after { check("a", true) })
        assertEquals("a b> c>x d e> f", after { check("c", true) })
        assertEquals("a b> c> d e> f", after("ax b>x c>x d e> f") { check("a", false) })
        assertEquals("a b> c>x d", after("ax b>x c>x d") { check("b", false) })
    }

    @Test
    fun removingAnItemRemovesThoseUnderItAndTellsWhoIsNext() {
        fun next(id: String, words: String = "a b> c> d e> f") = list(words).remove(id)
        assertEquals("d e> f", after { remove("a") })
        assertEquals("a b> c> f", after("a b> c> d e>x f") { remove("d") })
        assertEquals("d", next("a"))
        assertEquals("c", next("b"))
        assertEquals("f", next("e"))
        assertEquals("e", next("f"))
        assertEquals("a", next("b", "a b cx"))
        assertNull(next("a", "a bx"))
    }

    @Test
    fun aNewItemGoesUnderOneThatHasOthersThere() {
        val item = obj("id" to "n", "text" to "n", "checked" to false)
        assertEquals("a n> b> c", after("a b> c") { insert(item, "a") })
        assertEquals("a b> n> c", after("a b> c") { insert(item, "b") })
        assertEquals("a b> c n", after("a b> c") { insert(item, "c") })
        assertEquals("a n> b>x", after("a b>x") { insert(item, "a") })
        assertEquals("a b> n", after("a b>") { add(item, last = true) })
        assertEquals("n a b>", after("a b>") { add(item, last = false) })
    }

    @Test
    fun anItemJoinsTheOneAboveAndLeavesItsOwnThere() {
        assertEquals("a b> c> e> f", after { assertEquals("c", join("d")?.id) })
        assertEquals("a c> d e> f", after { assertEquals("a", join("b")?.id) })
        assertEquals("a b> c>x d", after("a b> c>x d e") { assertEquals("d", join("e")?.id) })
        assertEquals("a b> c", after("a b> c") { assertNull(join("a")) })
    }

    @Test
    fun aCheckedItemIsListedUnderTheOneItBelongsTo() {
        fun section(words: String) =
            list(words).checked().joinToString(" ") { (item, faded) ->
                if (faded) "(${item.id})" else item.id
            }
        assertEquals("(a) c e", section("a b> c>x d ex"))
        assertEquals("(a) b c (d) e", section("a b>x c>x d e>x"))
        assertEquals("a b", section("ax b>x c"))
        assertEquals("", section("a b>"))
    }
}
