package dev.openkeep.android

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class LabelsTest {
    private fun label(id: String, name: String, position: String?, parent: String? = null) =
        obj("id" to id, "name" to name, "parentId" to (parent ?: JSONObject.NULL)).apply {
            if (position != null) put("position", position)
        }

    private val labels =
        listOf(
            label("w", "work", "a3"),
            label("h", "Home", "a2"),
            label("e", "école", "a1"),
            label("g", "Garden", "b2", "h"),
            label("k", "Kitchen", "b1", "h"),
            label("p", "Pots", "c1", "k"),
            label("n", "New here", null),
        )

    private fun names(byHand: Boolean) = labels.arranged(byHand).map { it.name }

    @Test
    fun theyAreListedByNameWithTheOnesInsideAfterTheirOwn() {
        assertEquals(
            listOf("école", "Home", "Garden", "Kitchen", "Pots", "New here", "work"),
            names(byHand = false),
        )
    }

    @Test
    fun anAccountWithTheExtrasListsThemAsArranged() {
        assertEquals(
            listOf("école", "Home", "Kitchen", "Pots", "Garden", "work", "New here"),
            names(byHand = true),
        )
    }

    @Test
    fun oneWhoseParentIsGoneIsStillListed() {
        val rest = labels.filterNot { it.id == "h" }.arranged(byHand = false).map { it.name }
        assertEquals(listOf("école", "Garden", "Kitchen", "Pots", "New here", "work"), rest)
    }

    @Test
    fun deletingOneTakesTheOnesInsideIt() {
        assertEquals(setOf("h", "g", "k", "p"), labels.within("h"))
        assertEquals(setOf("w"), labels.within("w"))
    }

    @Test
    fun aNameIsTakenOnlyAmongItsNeighbors() {
        assertNull(labels.objection("Errands"))
        assertEquals(R.string.label_blank, labels.objection("  "))
        assertNull(labels.objection("x".repeat(LABEL_NAME_MAX)))
        assertEquals(R.string.label_long, labels.objection("x".repeat(LABEL_NAME_MAX + 1)))
        assertEquals(R.string.label_slash, labels.objection("a/b"))
        assertEquals(R.string.label_exists, labels.objection("HOME"))
        assertNull("its own name", labels.objection("HOME", "h"))
        assertNull("taken inside another label", labels.objection("Garden"))
        assertEquals(R.string.label_exists, labels.objection("garden", "k"))
    }
}
