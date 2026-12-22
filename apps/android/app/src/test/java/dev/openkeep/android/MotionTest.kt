package dev.openkeep.android

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import org.junit.Assert.*
import org.junit.Test

/** Pins the motion read from Keep 5.26 (its theme, Material's classes and its live view tree). */
class MotionTest {
    private val screen = Rect(0f, 0f, 1080f, 2400f)
    private val card = Rect(550f, 885f, 1059f, 1169f)

    @Test
    fun emphasizedCurveFollowsMaterialsPath() {
        // Solved independently from the path C .05,0 .133,.06 .167,.4 C .208,.82 .25,1 1,1.
        for ((x, y) in
            listOf(
                .05f to .0206f,
                .1f to .0935f,
                .1667f to .4003f,
                .25f to .7728f,
                .5f to .9506f,
            )) assertEquals("at $x", y, Emphasized.transform(x), .001f)
        assertEquals(0f, Emphasized.transform(0f), .0001f)
        assertEquals(1f, Emphasized.transform(1f), .0001f)
    }

    @Test
    fun openingGrowsTheCardToTheWindowAndFadesTheEditorInEarly() {
        val first = containerTransform(0f, card, screen, 31.5f, 0f, entering = true)
        assertEquals(card, first.container)
        assertEquals(31.5f, first.radius, .001f)
        assertEquals(0f, first.endAlpha, 0f)
        assertEquals(0f, first.scrim, 0f)
        val eighth = containerTransform(.125f, card, screen, 31.5f, 0f, entering = true)
        assertEquals(.5f, eighth.endAlpha, .001f)
        // Fitted to the width: both contents share the container's width.
        assertEquals(eighth.container.width, card.width * eighth.startScale, .01f)
        assertEquals(eighth.container.width, screen.width * eighth.endScale, .01f)
        val late = containerTransform(.75f, card, screen, 31.5f, 0f, entering = true)
        assertEquals("square from three quarters on", 0f, late.radius, .001f)
        val last = containerTransform(1f, card, screen, 31.5f, 0f, entering = true)
        assertEquals(screen, last.container)
        assertEquals(NOTE_SCRIM, last.scrim, 0f)
    }

    @Test
    fun closingKeepsTheEditorOpaqueUntilSixtyPercent() {
        fun at(p: Float) = containerTransform(p, screen, card, 73.5f, 31.5f, entering = false)
        assertEquals("rounded from the first frame", 73.5f, at(0f).radius, .001f)
        assertEquals(1f, at(.6f).startAlpha, 0f)
        assertEquals(.5f, at(.75f).startAlpha, .001f)
        assertEquals(0f, at(.9f).startAlpha, .001f)
        assertEquals(
            "the crop has reached the card by ninety percent",
            card.height * at(.95f).endScale,
            at(.95f).container.height,
            .01f,
        )
        assertEquals(card.left, at(1f).container.left, .01f)
        assertEquals(card.bottom, at(1f).container.bottom, .01f)
        assertEquals(0f, at(1f).scrim, 0f)
    }

    @Test
    fun fadeThroughSwapsAtThirtyFivePercent() {
        assertEquals(0f, FadeThrough(.35f).outgoing, 0f)
        assertEquals(0f, FadeThrough(.35f).incoming, 0f)
        assertEquals(.92f, FadeThrough(0f).scale, .0001f)
        assertEquals(1f, FadeThrough(1f).incoming, 0f)
    }

    @Test
    fun backGestureShrinksTheEditorTowardsTheFinger() {
        fun hold(progress: Float, left: Boolean, travel: Float) =
            backPreview(progress, left, travel, screen.size, 21f, 63f, 0f, 73.5f)
        val rest = hold(0f, true, 0f)
        assertEquals(1f, rest.scale, 0f)
        assertEquals(Offset.Zero, rest.offset)
        val full = hold(1f, true, 2400f)
        assertEquals(.9f, full.scale, .0001f)
        // Half the freed width less the 8 dp gap; at most 24 dp down.
        assertEquals(33f, full.offset.x, .01f)
        assertEquals(63f, full.offset.y, .01f)
        assertEquals(73.5f, full.radius, .001f)
        assertEquals(-33f, hold(1f, false, 0f).offset.x, .01f)
        // Read from Keep's editor with the finger held after 260 px, then 700 px across and 300
        // down.
        for ((scale, x, travel) in
            listOf(Triple(.9534f, 15.38f, 0f), Triple(.9152f, 27.99f, 300f))) {
            val progress =
                (0..1000)
                    .map { it / 1000f }
                    .minBy { kotlin.math.abs(hold(it, true, 0f).scale - scale) }
            val held = hold(progress, true, travel)
            assertEquals(x, held.offset.x, .2f)
            assertEquals(if (travel == 0f) 0f else 7.875f, held.offset.y, .01f)
        }
        val held = hold(.5f, true, 300f)
        assertEquals(1 - .1f * .8949f, held.scale, .0005f)
        assertEquals(1080 * held.scale, held.bounds(screen.size).width, .01f)
    }

    @Test
    fun thingsLetGoSettleLikeViewDragHelper() {
        // Keep's drawer: 840 px wide in a 1080 px window; opened from a standstill it takes 512 ms.
        fun drawer(delta: Float, velocity: Float) =
            settleMillis(delta, velocity, 1080f, 840f, 1050f, 21000f)
        assertEquals(512, drawer(840f, 0f))
        assertEquals(384, drawer(-420f, 0f))
        assertEquals("a slow drag counts as standing still", 384, drawer(420f, 1000f))
        assertEquals("never slower than this", 600, drawer(840f, 1100f))
        assertEquals("a fling goes by its speed", 4 * 102, drawer(420f, 5000f))
        assertEquals(0, drawer(0f, 5000f))
        assertEquals(0f, Settle.transform(0f), 0f)
        assertEquals(.96875f, Settle.transform(.5f), .0001f)
    }
}
