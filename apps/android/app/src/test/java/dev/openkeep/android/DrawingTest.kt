package dev.openkeep.android

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import kotlin.math.PI
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** The numbers are those of Keep on a screen of 1080 x 2400 px, with a page of as many units. */
class DrawingTest {
    private val screenful = 2253f

    private fun line(left: Float, top: Float, right: Float, bottom: Float, size: Float = 20f) =
        InkStroke(Tool.Marker, 0, size, floatArrayOf(left, top, right, bottom))

    private fun level(y: Float) = line(200f, y, 800f, y)

    private fun page(vararg strokes: InkStroke) = DrawingPage(1080, 2253, strokes.toList())

    private fun open(page: DrawingPage) = Drawing(page).also { it.fit(screenful / 1080) }

    @Test
    fun thePageGrowsAStrokeBehindTheInk() {
        val drawing = open(page())
        assertEquals(2253, drawing.page.height)
        val seen = mutableListOf<Int>()
        drawing.longer = { seen += drawing.page.height }
        drawing.add(level(300f))
        assertEquals(4055, drawing.page.height)
        drawing.add(level(3000f))
        assertEquals("only the first line counts yet", 4055, drawing.page.height)
        drawing.add(level(100f))
        assertEquals(3010 + 1802, drawing.page.height)
        assertEquals(listOf(4055, 4812), seen)
        drawing.undo()
        assertEquals("it stays as long", 4812, drawing.page.height)
        drawing.clear()
        assertEquals(2253, drawing.page.height)
        drawing.undo()
        assertEquals(4812, drawing.page.height)
    }

    @Test
    fun aPageHasRoomBelowAllOfItsInkWhenItOpens() {
        assertEquals(1010 + 1802, open(page(level(1000f))).page.height)
        assertFalse(open(page(level(1000f))).isNew)
        val deep = DrawingPage(400, 4000, listOf(line(0f, 3900f, 9f, 3900f)))
        assertEquals("ten widths at the most", 4000, open(deep).page.height)
        val photo = DrawingPage(1080, 720, listOf(level(700f)), photo = "photo")
        assertEquals(720, open(photo).page.height)
    }

    @Test
    fun aDrawingOpensWhereItsInkIs() {
        assertEquals(0f, page().start(screenful))
        assertEquals(0f, page(level(2000f)).start(screenful))
        assertEquals(2990f - 108, page(level(3000f)).start(screenful))
        assertEquals(0f, page(level(3000f), level(50f)).start(screenful))
    }

    @Test
    fun thePictureOfADrawingIsAScreenful() {
        fun excerpt(vararg strokes: InkStroke) =
            DrawingPage(1080, 9000, strokes.toList()).excerpt(screenful)
        assertEquals(Rect(0f, 0f, 1080f, 2253f), excerpt(level(600f)))
        assertEquals(Rect(0f, 0f, 1080f, 2253f), excerpt(level(600f), level(1500f)))
        assertEquals(Rect(0f, 0f, 1080f, 2160f), excerpt(level(600f), level(5000f)))
        assertEquals(Rect(0f, 2882f, 1080f, 5135f), excerpt(level(3000f), level(3500f)))
        val wide = DrawingPage(1200, 800, listOf(level(300f)))
        assertEquals("what a browser drew", Rect(0f, 0f, 1200f, 800f), wide.excerpt(screenful))
        val photo = DrawingPage(1200, 800, listOf(level(300f)), photo = "photo")
        assertEquals(Rect(0f, 0f, 1200f, 800f), photo.excerpt(screenful))
    }

    @Test
    fun theGridIsAsFineAsInKeepExceptOnWidePages() {
        assertEquals(35f * 411 / 1080, DrawingPage(411, 858).step, .001f)
        assertEquals(24f, DrawingPage(1200, 800, grid = Grid.Squares).step)
        assertEquals(32f, DrawingPage(1200, 800, grid = Grid.Rules).step)
        assertEquals(35f, DrawingPage(1080, 800, photo = "photo", grid = Grid.Rules).step, .001f)
    }

    @Test
    fun aPageComesBackAsItWasWithWhatThisVersionDoesNotKnow() {
        val data =
            """{"version":1,"width":800,"height":600,"background":"dots","photoAttachmentId":"p",
                "strokes":[{"tool":"pen","color":"#ff0000","size":3,"points":[1,2]}],"by":"me"}"""
        val page = DrawingPage.decode(JSONObject(data))
        assertEquals(Grid.Dots, page.grid)
        assertEquals("p", page.photo)
        val again = page.with(grid = Grid.Rules).encode()
        assertEquals("me", again.getString("by"))
        assertEquals("rules", again.getString("background"))
        assertEquals(1, again.getJSONArray("strokes").length())
        assertTrue(page.isLike(DrawingPage.decode(page.encode())))
        assertFalse(page.isLike(page.with(grid = Grid.None)))
        assertFalse(page.isLike(page.with(strokes = emptyList())))
    }

    @Test
    fun everyChangeCanBeUndoneAndDoneAgain() {
        val drawing = open(page())
        assertFalse(drawing.canUndo)
        val one = level(300f)
        val two = level(600f)
        drawing.add(one)
        drawing.add(two)
        drawing.erase(setOf(one.key, two.key))
        assertTrue(drawing.isEmpty)
        drawing.undo()
        assertEquals("a swipe of the eraser is one step", listOf(one, two), drawing.page.strokes)
        drawing.undo()
        assertEquals(listOf(one), drawing.page.strokes)
        assertTrue(drawing.canRedo)
        drawing.redo()
        assertEquals(listOf(one, two), drawing.page.strokes)
        drawing.add(level(900f))
        assertTrue(drawing.canRedo.not())
        drawing.clear()
        drawing.undo()
        assertEquals(3, drawing.page.strokes.size)
    }

    @Test
    fun whatIsChosenIsLetGoWhenTheScreenTurns() {
        val drawing = open(page())
        drawing.add(level(300f))
        drawing.choose(Offset(500f, 300f), 10f)
        assertEquals(1, drawing.chosen.size)
        drawing.fit(1000f / 2253)
        assertTrue(drawing.chosen.isEmpty())
        assertNull(drawing.frame)
        assertEquals(1, drawing.page.strokes.size)
    }

    @Test
    fun onceTheScreenHasTurnedWhatWasDrawnNeedsAnotherPicture() {
        val drawing = open(page())
        drawing.fit(1000f / 2253)
        assertFalse("nobody drew", drawing.isNew)
        drawing.add(level(300f))
        drawing.keep(drawing.page)
        assertFalse(drawing.isNew)
        drawing.fit(2253f / 1080)
        assertTrue(drawing.isNew)
        drawing.keep(drawing.page)
        assertFalse(drawing.isNew)
    }

    @Test
    fun theGridIsNoStepToUndo() {
        val drawing = open(page())
        drawing.print(Grid.Dots)
        assertFalse(drawing.canUndo)
        assertTrue(drawing.isNew)
        drawing.add(level(300f))
        drawing.undo()
        assertEquals(Grid.Dots, drawing.page.grid)
    }

    @Test
    fun whatIsKeptIsNoLongerNew() {
        val drawing = open(page(level(300f)))
        assertFalse(drawing.isNew)
        drawing.add(level(600f))
        assertTrue(drawing.isNew)
        drawing.keep(drawing.page)
        assertFalse(drawing.isNew)
        drawing.undo()
        assertTrue(drawing.isNew)
        drawing.redo()
        assertFalse(drawing.isNew)
    }

    @Test
    fun aTouchChoosesTheUppermostStroke() {
        val one = level(300f)
        val two = level(320f)
        val drawing = open(page(one, two))
        drawing.choose(Offset(500f, 300f), reach = 20f)
        assertEquals(setOf(two.key), drawing.chosen)
        drawing.choose(Offset(500f, 700f), reach = 20f)
        assertEquals(emptySet<Int>(), drawing.chosen)
        assertNull(drawing.frame)
        drawing.choose(Rect(400f, 200f, 400f, 900f))
        assertEquals(setOf(one.key, two.key), drawing.chosen)
        drawing.chooseNone()
        assertTrue(drawing.chosen.isEmpty())
    }

    @Test
    fun whatIsChosenStaysSoWhileItIsMovedAndGoesWithItsStroke() {
        val drawing = open(page())
        drawing.add(level(300f))
        val key = drawing.page.strokes.single().key
        drawing.choose(Rect(0f, 0f, 1080f, 900f))
        drawing.turn(Turn.move(10f, 50f))
        assertEquals(setOf(key), drawing.chosen)
        assertEquals(Offset(510f, 350f), drawing.frame!!.center)
        assertEquals(350f, drawing.page.strokes.single().points[1])
        drawing.undo()
        assertEquals(setOf(key), drawing.chosen)
        assertEquals(Offset(500f, 300f), drawing.frame!!.center)
        drawing.undo()
        assertTrue(drawing.chosen.isEmpty())
        drawing.redo()
        assertTrue(drawing.chosen.isEmpty())
    }

    @Test
    fun nothingChangesWithoutAChange() {
        val drawing = open(page(level(300f)))
        val before = drawing.page
        drawing.erase(emptySet())
        drawing.turn(Turn.move(1f, 1f))
        drawing.undo()
        assertSame(before, drawing.page)
    }

    /** A frame of 400 x 200 around 500, 300, on a screen that shows a dp as 2.625 units. */
    private val frame = Frame(Rect(300f, 200f, 700f, 400f))
    private val dp = 2.625f

    private fun Frame.pull(grip: Grip, x: Float, y: Float) =
        pull(grip, Offset.Zero, Offset(x, y), dp)

    @Test
    fun aFingerTakesHoldOfWhatIsNearest() {
        assertEquals(Grip.TopLeft, frame.grip(Offset(290f, 190f), dp))
        assertEquals(Grip.Right, frame.grip(Offset(760f, 300f), dp))
        assertEquals(Grip.Move, frame.grip(Offset(500f, 300f), dp))
        assertEquals("the circle above it", Grip.Turn, frame.grip(Offset(500f, 120f), dp))
        assertEquals("beside the frame", Grip.Move, frame.grip(Offset(845f, 300f), dp))
        assertNull(frame.grip(Offset(860f, 300f), dp))
    }

    @Test
    fun aCornerKeepsTheProportions() {
        // The finger is at 5/4 of the width and at 3/2 of the height: the smaller one counts.
        val turn = frame.pull(Grip.BottomRight, 800f, 500f)
        assertEquals(1.25f, turn.scale, .001f)
        assertEquals("the other corner stays", 300f, turn.x(300f, 200f), .001f)
        assertEquals(200f, turn.y(300f, 200f), .001f)
        assertEquals(800f, turn.x(700f, 400f), .001f)
        assertEquals(450f, turn.y(700f, 400f), .001f)
    }

    @Test
    fun aSideGrowsToBothOfTheOthers() {
        val turn = frame.pull(Grip.Left, 100f, 900f)
        assertEquals(1.5f, turn.scale, .001f)
        assertEquals(700f, turn.x(700f, 300f), .001f)
        assertEquals("the middle stays level", 300f, turn.y(700f, 300f), .001f)
        assertEquals(150f, turn.y(300f, 200f), .001f)
    }

    @Test
    fun theInkGetsNoSmallerThanAFinger() {
        val least = 25 * dp / 200
        assertEquals(least, frame.pull(Grip.BottomRight, 310f, 210f).scale, .001f)
        assertEquals("nor does it turn over", least, frame.pull(Grip.Right, 0f, 0f).scale, .001f)
        val thin = Frame(Rect(300f, 200f, 700f, 203f))
        assertEquals("thin to begin with", 1f, thin.pull(Grip.Right, 500f, 200f).scale, .001f)
        assertEquals(1.5f, thin.pull(Grip.Right, 900f, 200f).scale, .001f)
    }

    @Test
    fun theCircleTurnsTheFrameToTheFinger() {
        val turn = frame.pull(Grip.Turn, 900f, 300f)
        assertEquals(PI / 2, turn.angle, .001)
        assertEquals(500f, turn.x(500f, 300f), .001f)
        val turned = frame.turned(turn)
        assertEquals(500f + 100 + 30 * dp, turned.place(Grip.Turn, dp).x, .01f)
        assertEquals(300f, turned.place(Grip.Turn, dp).y, .01f)
        // On the turned frame, a side is pulled along the way it points to now.
        val bottom = turned.place(Grip.Bottom, dp)
        assertEquals(400f, bottom.x, .01f)
        assertEquals(1.5f, turned.pull(Grip.Bottom, 300f, 300f).scale, .001f)
        assertEquals(0.0, turned.turned(turned.pull(Grip.Turn, 500f, 0f)).angle, .001)
    }

    @Test
    fun twoFingersMoveScaleAndTurnAtOnce() {
        val turn =
            frame.pull(
                Offset(400f, 300f),
                Offset(600f, 300f),
                Offset(500f, 100f),
                Offset(500f, 500f),
                dp,
            )
        assertEquals(2f, turn.scale, .001f)
        assertEquals(PI / 2, turn.angle, .001)
        assertEquals(500f, turn.x(400f, 300f), .001f)
        assertEquals(100f, turn.y(400f, 300f), .001f)
        assertEquals(500f, turn.y(600f, 300f), .001f)
    }

    @Test
    fun theChosenInkGrowsNoWiderThanTheServerTakes() {
        val drawing = open(page(line(100f, 100f, 200f, 200f, size = 50f)))
        assertEquals(1f, drawing.largest)
        drawing.choose(Rect(0f, 0f, 900f, 900f))
        assertEquals(4f, drawing.largest, .001f)
    }

    /** What shows of [page] on Keep's canvas in the lab. */
    private fun camera(page: DrawingPage, wide: Int = 1080, high: Int = 2096) =
        Camera.first(open(page), wide, high)

    @Test
    fun aDrawingShowsTheMiddleOfTheScreenfulThatHasTheInk() {
        val new = camera(page())
        assertEquals(1f, new.zoom)
        assertEquals("as much is hidden above as below", 78.5f, new.y)
        assertEquals(78.5f, camera(page(level(1000f))).y)
        val deep = level(3000f)
        assertEquals(2990 - 108 + 78.5f, camera(DrawingPage(1080, 9000, listOf(deep))).y)
        assertEquals("no farther than the page", 4812f - 2096, camera(page(deep)).y)
        val aside = camera(page(), 2264, 838)
        assertEquals("as wide as the screen", 2264 / 1080f, aside.zoom)
        assertEquals((2253 - 838 / aside.zoom) / 2, aside.y, .01f)
    }

    @Test
    fun aPhotoCoversTheScreen() {
        val photo = camera(DrawingPage(1080, 720, photo = "photo"))
        assertEquals(2096 / 720f, photo.zoom)
        assertEquals(0f, photo.y)
        assertEquals("its middle shows", (1080 - 1080 / photo.zoom) / 2, photo.x, .01f)
    }

    @Test
    fun fingersTakeThePageAlongUpToItsEdges() {
        val page = page()
        val first = camera(page)
        val place = first.page(Offset(500f, 900f))
        val closer = first.moved(page, Offset(500f, 900f), Offset(600f, 700f), by = 3f)
        assertEquals(3f, closer.zoom)
        assertEquals(place.x, closer.page(Offset(600f, 700f)).x, .01f)
        assertEquals(place.y, closer.page(Offset(600f, 700f)).y, .01f)
        val corner = closer.moved(page, Offset.Zero, Offset(9000f, 9000f))
        assertEquals(Offset.Zero, corner.page(Offset.Zero))
        val other = closer.moved(page, Offset(9000f, 9000f), Offset.Zero)
        assertEquals(1080f, other.page(Offset(1080f, 2096f)).x, .01f)
        assertEquals(2253f, other.page(Offset(1080f, 2096f)).y, .01f)
    }

    @Test
    fun aPageIsNeverSmallerThanTheScreenNorMoreThanTenTimesAsLarge() {
        val page = page()
        val middle = Offset(540f, 1048f)
        assertEquals(1f, camera(page).moved(page, middle, middle, by = .2f).zoom)
        assertEquals(10f, camera(page).moved(page, middle, middle, by = 40f).zoom)
        val photo = DrawingPage(1080, 720, photo = "photo")
        val most = camera(photo).moved(photo, middle, middle, by = 40f).zoom
        assertEquals(10 * 2096 / 720f, most, .01f)
    }

    @Test
    fun aPageWarnsBeforeItIsFull() {
        assertEquals(DrawingRoom.Enough, DrawingRoom.of(1600, 800_000))
        assertEquals(DrawingRoom.Little, DrawingRoom.of(1601, 0))
        assertEquals(DrawingRoom.Little, DrawingRoom.of(3, 850_000))
        assertEquals(DrawingRoom.None, DrawingRoom.of(1901, 0))
        assertEquals(DrawingRoom.None, DrawingRoom.of(3, 1_000_000))
    }
}
