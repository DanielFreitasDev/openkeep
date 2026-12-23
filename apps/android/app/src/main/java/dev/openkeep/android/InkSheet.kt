package dev.openkeep.android

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.animation.TimeInterpolator
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.drawable.LayerDrawable
import android.util.AttributeSet
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.DrawableRes
import androidx.annotation.IdRes
import androidx.core.content.edit
import androidx.core.view.children
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import com.google.android.material.R.attr.colorOnSurface
import com.google.android.material.tabs.TabLayout
import java.util.EnumMap
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin

/** The tool in hand and what each of them draws with, for every drawing on this device. */
internal class InkTools(context: Context) {
    private val memory = context.getSharedPreferences("ink", Context.MODE_PRIVATE)
    private val looks = EnumMap<Tool, InkLook>(Tool::class.java)

    /** A tool without ink is not what the next drawing begins with. */
    var tool = memory.getString("tool", null).among(Tool.entries) ?: Tool.Pen
        set(value) {
            field = value
            memory.edit { putString("tool", value.name.takeIf { value.hasInk }) }
        }

    /** Whether somebody has been told why pages get longer. That happens once. */
    var explained = memory.getBoolean("explained", false)
        set(value) {
            field = value
            memory.edit { putBoolean("explained", value) }
        }

    init {
        for ((tool, usual) in usual) {
            val color = memory.getString("${tool.name}-color", null).among(InkColor.entries)
            val size = memory.getString("${tool.name}-size", null).among(InkSize.entries)
            looks[tool] = InkLook(color ?: usual.color, size ?: usual.size)
        }
    }

    operator fun get(tool: Tool) = looks.getValue(tool)

    operator fun set(tool: Tool, look: InkLook) {
        looks[tool] = look
        memory.edit {
            putString("${tool.name}-color", look.color.name)
            putString("${tool.name}-size", look.size.name)
        }
    }

    private fun <T : Enum<T>> String?.among(all: List<T>) = all.find { it.name == this }

    private companion object {
        val usual =
            mapOf(
                Tool.Pen to InkLook(InkColor.Cyan, InkSize.Medium),
                Tool.Marker to InkLook(InkColor.Red, InkSize.Large),
                Tool.Highlighter to InkLook(InkColor.Yellow, InkSize.Large),
            )
    }
}

/**
 * The tools at the bottom of a drawing. A tap on the one in hand opens a drawer with what there is
 * to choose for it, which a finger can also pull up or down.
 */
@SuppressLint("ClickableViewAccessibility")
internal class InkSheet(context: Context, attrs: AttributeSet) : LinearLayout(context, attrs) {
    interface Events {
        /** Another tool is in hand, or the same one looks different. */
        fun chosen()

        fun clear()

        fun chooseNone()
    }

    private lateinit var tools: InkTools
    private lateinit var events: Events
    private val tabs: TabLayout by lazy { findViewById(R.id.ink_tabs) }
    private val drawers = EnumMap<Tool, InkDrawer>(Tool::class.java)
    private val slop = ViewConfiguration.get(context).scaledTouchSlop

    /** Where the finger came down, from the bottom, and whether the sheet follows it now. */
    private var pressed = 0f
    private var pulls = false

    /** How high the drawer was when a finger began to pull it, and where on the screen it was. */
    private var before = 0
    private var beganAt: Float? = null

    private val drawer
        get() = drawers.getValue(tools.tool)

    private val flings =
        GestureDetector(
            context,
            object : GestureDetector.SimpleOnGestureListener() {
                override fun onFling(
                    first: MotionEvent?,
                    last: MotionEvent,
                    velocityX: Float,
                    velocityY: Float,
                ): Boolean {
                    val drawer = drawer
                    val to = if (velocityY < 0) drawer.high else 0
                    drawer.slide(to, DecelerateInterpolator(), settling(drawer.height, velocityY))
                    return true
                }
            },
        )

    /** How long a drawer takes that is let go at this speed, as in the library's own sheets. */
    private fun settling(height: Int, speed: Float): Long {
        if (speed == 0f || height == 0) return SETTLE_LEAST
        val half = height / 2
        val way = half + sin(.5 * SETTLE_ANGLE) * half
        return (4 * (1000 * abs(way / speed)).roundToInt()).toLong().coerceIn(SETTLE_LEAST, SLIDE)
    }

    fun begin(tools: InkTools, events: Events) {
        this.tools = tools
        this.events = events
        for ((tool, tab) in all) {
            val drawer = findViewById<InkDrawer>(tab.drawer)
            drawers[tool] = drawer
            if (drawer is InkDrawer.Looks)
                drawer.begin(tools[tool]) {
                    tools[tool] = it
                    show(tool)
                    events.chosen()
                }
        }
        findViewById<View>(R.id.ink_clear).setOnClickListener { events.clear() }
        findViewById<View>(R.id.ink_none).setOnClickListener { events.chooseNone() }
        for (tool in Tool.entries) {
            val icon = ImageView(context)
            icon.setImageResource(all.getValue(tool).icon)
            val side = context.pixels(24f)
            icon.layoutParams = LayoutParams(side, side)
            tabs.addTab(tabs.newTab().setCustomView(icon), false)
            show(tool)
        }
        tabs.selectTab(tabs.getTabAt(tools.tool.ordinal))
        show(tools.tool)
        showOnly(drawer)
        tabs.addOnTabSelectedListener(
            object : TabLayout.OnTabSelectedListener {
                override fun onTabSelected(tab: TabLayout.Tab) = take(Tool.entries[tab.position])

                override fun onTabUnselected(tab: TabLayout.Tab) {}

                override fun onTabReselected(tab: TabLayout.Tab) = turn()
            }
        )
        setOnTouchListener { _, event ->
            pull(event)
            true
        }
    }

    /** Has the tab of [tool] tell whether that is in hand, and with which color. */
    private fun show(tool: Tool) {
        val icon = tabs.getTabAt(tool.ordinal)?.customView as? ImageView ?: return
        val inHand = tool == tools.tool
        val name = context.getString(tool.label)
        icon.isActivated = inHand
        icon.contentDescription =
            when {
                !inHand -> name
                !tool.hasInk -> name
                else ->
                    context.getString(R.string.ink_tool_on, name) +
                        ": " +
                        context.getString(tools[tool].color.label)
            }
        if (!tool.hasInk) return
        val color = tools[tool].color
        val layers = icon.drawable as LayerDrawable
        val white = color == InkColor.White
        val cap = if (inHand && !white) color.color else GRAY
        layers.findDrawableByLayerId(R.id.ink_cap).setTint(cap)
        layers.findDrawableByLayerId(R.id.ink_inside).alpha = if (inHand && white) 255 else 0
    }

    /** Takes another tool in hand. The drawer of the last one closes. */
    private fun take(tool: Tool) {
        val last = tools.tool
        val old = drawer
        tools.tool = tool
        show(last)
        show(tool)
        val next = drawer
        // Somebody quick can have opened that one by the time the other is gone.
        val then = { if (drawer === next) showOnly(next) }
        if (old.height > 0) old.slide(0, then = then) else then()
        say(context.getString(R.string.ink_tool_chosen, context.getString(tool.label)))
        events.chosen()
    }

    private fun say(text: String) {
        val manager = context.getSystemService(AccessibilityManager::class.java)
        if (!manager.isEnabled) return
        @Suppress("DEPRECATION")
        val event = AccessibilityEvent.obtain(AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED)
        event.text.add(text)
        event.className = InkSheet::class.java.name
        event.packageName = context.packageName
        manager.sendAccessibilityEvent(event)
    }

    private fun showOnly(drawer: InkDrawer) {
        for (other in drawers.values) other.isVisible = other === drawer
    }

    /** Opens the drawer of the tool in hand, or closes it. */
    private fun turn() {
        val drawer = drawer
        if (drawer.height > 0) return close()
        showOnly(drawer)
        drawer.slide(drawer.low) { drawer.attend() }
    }

    fun close() {
        if (drawer.height > 0) drawer.slide(0)
    }

    /** Tells whether there is anything chosen that could be let go of. */
    fun chose(any: Boolean) {
        findViewById<View>(R.id.ink_none).isEnabled = any
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val screen = resources.configuration
        val narrow =
            screen.orientation != Configuration.ORIENTATION_LANDSCAPE &&
                screen.screenWidthDp < WIDTH_MOST
        val room = MeasureSpec.getSize(widthMeasureSpec)
        val width = if (narrow) room else minOf(room, context.pixels(WIDTH))
        super.onMeasure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), heightMeasureSpec)
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        val place = height - event.y
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                pressed = place
                pulls = false
            }
            MotionEvent.ACTION_MOVE -> if (abs(place - pressed) > slop) pulls = true
            MotionEvent.ACTION_UP,
            MotionEvent.ACTION_CANCEL -> pulls = false
        }
        return pulls
    }

    /** Has the drawer follow the finger, which stays in its place while the sheet moves. */
    private fun pull(event: MotionEvent) {
        val still = MotionEvent.obtain(event).apply { setLocation(event.x, event.rawY) }
        val flung = flings.onTouchEvent(still)
        still.recycle()
        val drawer = drawer
        val from = beganAt
        val wanted = before + ((from ?: 0f) - event.rawY).toInt()
        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> {
                if (from == null) {
                    before = drawer.height
                    beganAt = event.rawY
                    return
                }
                val next = wanted.coerceIn(0, drawer.high)
                drawer.isVisible = true
                drawer.size((next + drawer.layoutParams.height) / 2)
            }
            MotionEvent.ACTION_UP,
            MotionEvent.ACTION_CANCEL -> {
                beganAt = null
                if (from == null || flung) return
                val high = event.actionMasked == MotionEvent.ACTION_UP
                drawer.slide(
                    when {
                        high && abs(wanted - drawer.high) < abs(wanted - drawer.low) -> drawer.high
                        wanted < drawer.low / 2 -> 0
                        else -> drawer.low
                    }
                )
            }
        }
    }

    internal companion object {
        /** All drawers move for this long, unless a finger threw them. */
        const val SLIDE = 300L
        private const val SETTLE_LEAST = 70L
        private const val SETTLE_ANGLE = .4712389

        /** On wide screens the sheet is this wide, in dp. */
        private const val WIDTH = 360f
        private const val WIDTH_MOST = 410

        private const val GRAY = 0xff757575.toInt()

        private class Tab(@param:DrawableRes val icon: Int, @param:IdRes val drawer: Int)

        private val all =
            mapOf(
                Tool.Select to Tab(R.drawable.ink_select, R.id.ink_select),
                Tool.Erase to Tab(R.drawable.ink_erase, R.id.ink_erase),
                Tool.Pen to Tab(R.drawable.ink_pen, R.id.ink_pen),
                Tool.Marker to Tab(R.drawable.ink_marker, R.id.ink_marker),
                Tool.Highlighter to Tab(R.drawable.ink_highlighter, R.id.ink_highlighter),
            )
    }
}

/** What there is to choose for a tool. It is out of sight, open, or for some of them wide open. */
internal abstract class InkDrawer(context: Context, attrs: AttributeSet) :
    LinearLayout(context, attrs) {
    abstract val low: Int

    abstract val high: Int

    private var sliding: ValueAnimator? = null
    private var goal = 0

    open fun size(height: Int) = updateLayoutParams { this.height = height }

    /** Has the keyboard and the screen reader go on in here. */
    open fun attend() {
        requestFocus()
        sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_FOCUSED)
    }

    /** Takes the drawer to another height. One that is on its way elsewhere gets there at once. */
    fun slide(
        to: Int,
        curve: TimeInterpolator = AccelerateDecelerateInterpolator(),
        time: Long = InkSheet.SLIDE,
        then: () -> Unit = {},
    ) {
        val from = height
        val end = to.coerceIn(0, high)
        sliding
            ?.takeIf { it.isRunning }
            ?.let {
                if (goal == end) return
                it.cancel()
            }
        goal = end
        sliding =
            ValueAnimator.ofInt(from, end).apply {
                interpolator = curve
                duration = time
                addUpdateListener { size(it.animatedValue as Int) }
                addListener(
                    object : AnimatorListenerAdapter() {
                        override fun onAnimationCancel(animation: Animator) = size(end)

                        override fun onAnimationEnd(animation: Animator) = then()
                    }
                )
                start()
            }
    }

    /** A single button. */
    class Command(context: Context, attrs: AttributeSet) : InkDrawer(context, attrs) {
        override val low = context.pixels(48f)
        override val high = low

        override fun onViewAdded(child: View?) {
            super.onViewAdded(child)
            // Keep has no bold face for these, and so its regular one is drawn thicker.
            (child as? TextView)?.paint?.isFakeBoldText = true
        }
    }

    /** The colors and the sizes of an ink. Wide open it has all of the colors. */
    class Looks(context: Context, attrs: AttributeSet) : InkDrawer(context, attrs) {
        private val row = context.pixels(48f)
        private val gap = context.pixels(8f)
        private val button = context.pixels(40f)
        private val side = context.pixels(16f)

        /** How high all of the colors are together. */
        private var whole = 0
        private val colors: InkColors
        private val line: View
        private val sizes: LinearLayout

        override val low = 2 * row + gap

        override val high
            get() = whole + row + 2 * gap

        init {
            inflate(context, R.layout.ink_looks, this)
            colors = findViewById(R.id.ink_colors)
            line = findViewById(R.id.ink_line)
            sizes = findViewById(R.id.ink_sizes)
            colors.more.setOnClickListener { slide(if (height == high) low else high) }
        }

        fun begin(first: InkLook, choose: (InkLook) -> Unit) {
            var look = first
            colors.begin(look.color) {
                look = look.copy(color = it)
                choose(look)
            }
            val dots = InkSize.entries.map { InkDot(context, it) }
            fun mark() {
                for (dot in dots) dot.mark(dot.size == look.size)
            }
            for (dot in dots) {
                sizes.addView(dot, LayoutParams(button, button, 1f))
                dot.setOnClickListener {
                    look = look.copy(size = dot.size)
                    mark()
                    choose(look)
                }
            }
            mark()
        }

        override fun attend() {
            colors.requestFocus()
            colors.sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_FOCUSED)
        }

        override fun size(height: Int) {
            super.size(height)
            if (height == high) colors.more.setImageResource(R.drawable.ink_fold)
            else if (height <= low) colors.more.setImageResource(R.drawable.ink_unfold)
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val height = MeasureSpec.getSize(heightMeasureSpec)
            whole = (MeasureSpec.getSize(widthMeasureSpec) - 2 * side) / 2
            // The measurement right below goes by this, so there is no need to ask for another.
            colors.layoutParams.height = minOf(button + maxOf(height - low, 0), whole)
            line.isInvisible = height <= low
            super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        }
    }
}

/** The colors, eight to a row, with a button in the place of the eighth that shows all rows. */
internal class InkColors(context: Context, attrs: AttributeSet) : ViewGroup(context, attrs) {
    private val buttons = InkColor.entries.map { InkSpot(context, it) }
    private var chosen: InkSpot? = null

    val more =
        ImageView(context).apply {
            contentDescription = context.getString(R.string.ink_palette)
            scaleType = ImageView.ScaleType.CENTER_INSIDE
            setImageResource(R.drawable.ink_unfold)
        }

    init {
        for ((i, button) in buttons.withIndex()) {
            addView(button)
            if (i == IN_ROW - 1) addView(more)
        }
    }

    fun begin(first: InkColor, choose: (InkColor) -> Unit) {
        chosen = buttons.first { it.color == first }.also { it.mark(true) }
        for (button in buttons) button.setOnClickListener {
            button.mark(true)
            if (chosen === button) return@setOnClickListener
            chosen?.mark(false)
            chosen = button
            choose(button.color)
        }
    }

    override fun onMeasure(widthSpec: Int, heightSpec: Int) {
        val side = MeasureSpec.getSize(widthSpec) / COLUMNS
        val square = MeasureSpec.makeMeasureSpec(side, MeasureSpec.EXACTLY)
        for (child in children) child.measure(square, square)
        setMeasuredDimension(side * COLUMNS, resolveSize(side * ROWS, heightSpec))
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val side = measuredWidth / COLUMNS
        fun place(child: View, row: Int, column: Int) {
            val rtl = layoutDirection == LAYOUT_DIRECTION_RTL
            val x = side * if (rtl) COLUMNS - 1 - column else column
            child.layout(x, row * side, x + side, (row + 1) * side)
        }
        // The last place of a row is empty but for that of the first one.
        for ((i, button) in buttons.withIndex()) place(button, i / IN_ROW, i % IN_ROW)
        place(more, 0, IN_ROW)
    }

    private companion object {
        const val COLUMNS = 8
        const val ROWS = 4
        const val IN_ROW = 7
    }
}

/** A color to choose, which grows when it is. */
internal class InkSpot(context: Context, val color: InkColor) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val side = context.pixels(20f)
    private val rim = context.pixels(1f)
    private val large = context.pixels(32f).toFloat() / side
    private var on = false

    init {
        isClickable = true
        contentDescription = context.getString(color.label)
    }

    fun mark(chosen: Boolean) {
        val name = context.getString(color.label)
        contentDescription = if (chosen) context.getString(R.string.ink_color_on, name) else name
        val from = if (on) large else 1f
        val to = if (chosen) large else 1f
        if (width == 0) {
            on = chosen
            scaleX = to
            scaleY = to
            return
        }
        if (!chosen && !on) return
        // One that is chosen already answers a tap with a little jump.
        val way = if (chosen && on) floatArrayOf(from, large * JUMP, to) else floatArrayOf(from, to)
        AnimatorSet().run {
            playTogether(
                ObjectAnimator.ofFloat(this@InkSpot, SCALE_X, *way),
                ObjectAnimator.ofFloat(this@InkSpot, SCALE_Y, *way),
            )
            interpolator = AccelerateDecelerateInterpolator()
            duration = GROW
            addListener(
                object : AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: Animator) {
                        scaleX = to
                        scaleY = to
                        on = chosen
                    }
                }
            )
            start()
        }
    }

    override fun onDraw(canvas: Canvas) {
        val x = (width - side) / 2 + side / 2f
        val y = (height - side) / 2 + side / 2f
        paint.style = Paint.Style.FILL
        paint.color = color.color
        if (color != InkColor.White) return canvas.drawCircle(x, y, side / 2f, paint)
        // It would not show on the sheet without a rim.
        canvas.drawCircle(x, y, (side - rim) / 2f, paint)
        paint.style = Paint.Style.STROKE
        paint.color = RIM
        paint.strokeWidth = rim.toFloat()
        canvas.drawCircle(x, y, (side - rim) / 2f, paint)
    }

    private companion object {
        const val JUMP = 1.2f
        const val GROW = 120L
        const val RIM = 0xffbcbcbc.toInt()
    }
}

/** A size to choose, with a ring around it when it is. */
internal class InkDot(context: Context, val size: InkSize) : View(context) {
    private val dot = Paint(Paint.ANTI_ALIAS_FLAG)
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG)
    private val density = context.resources.displayMetrics.density
    private val reach = context.pixels(size.dot) / 2f

    init {
        isClickable = true
        dot.color = context.themeColor(colorOnSurface)
        ring.color = dot.color
        ring.style = Paint.Style.STROKE
        ring.strokeWidth = 2 * density
    }

    fun mark(chosen: Boolean) {
        val name = context.getString(size.label)
        contentDescription = if (chosen) context.getString(R.string.ink_size_on, name) else name
        isActivated = chosen
        isSelected = chosen
        invalidate()
    }

    override fun getAccessibilityClassName(): CharSequence = Button::class.java.name

    override fun onDraw(canvas: Canvas) {
        canvas.drawCircle(width / 2f, height / 2f, reach, dot)
        if (isActivated) canvas.drawCircle(width / 2f, height / 2f, 16 * density, ring)
    }
}
