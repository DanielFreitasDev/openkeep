package dev.openkeep.android

import android.animation.LayoutTransition
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Drawable
import android.graphics.drawable.LayerDrawable
import android.os.Bundle
import android.util.AttributeSet
import android.util.TypedValue
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.animation.AnimationUtils
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentDialog
import androidx.annotation.AttrRes
import androidx.annotation.DrawableRes
import androidx.annotation.IdRes
import androidx.annotation.StringRes
import androidx.appcompat.R.attr.colorPrimary
import androidx.appcompat.content.res.AppCompatResources
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.core.graphics.Insets
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.children
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.core.view.updatePadding
import androidx.core.widget.NestedScrollView
import com.google.android.material.R as MaterialR
import com.google.android.material.button.MaterialButton
import com.google.android.material.focus.FocusRingDrawable
import com.google.android.material.shape.ShapeAppearanceModel
import kotlin.math.min

/** What can be done on the page of the accounts besides reading it. */
internal interface AccountEvents {
    /** Goes on with the notes of [account]. */
    fun choose(account: Account)

    fun add()

    fun manage()
}

/**
 * The page behind the disc of the [account] in use, with the other ones of [everyone] here to
 * change to. It is built like the page that Google's apps have there, and like that one it slides
 * in from the side, or fades in as a card on a large screen, unless it is only there again after
 * the device was turned. [folded] then says whether its list was folded, which [keep] is told for
 * that.
 */
internal class AccountMenu(
    look: BoardContext,
    private val account: Account,
    private val everyone: List<Account>,
    private val folded: Boolean?,
    private val keep: (folded: Boolean) -> Unit,
    private val events: AccountEvents,
) : ComponentDialog(look, R.style.AccountMenu) {
    private val dark = look.dark
    private val inflater = LayoutInflater.from(context)
    @SuppressLint("InflateParams")
    private val root = inflater.inflate(R.layout.account_menu, null) as ViewGroup
    private val card: View? = root.findViewById(R.id.account_menu_card)
    private val current: View = root.findViewById(R.id.account_menu_current)
    private val mark: ImageView = root.findViewById(R.id.account_menu_mark)
    private val bar: ViewGroup = root.findViewById(R.id.account_menu_bar)
    /** What there is besides the account in use. A tap on that one hides it and brings it back. */
    private val rest: ViewGroup = root.findViewById(R.id.account_menu_rest)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(root)
        ViewCompat.setAccessibilityPaneTitle(
            card ?: root,
            listOf(R.string.a11y_account, R.string.account_menu_dialog)
                .joinToString("\n", transform = context::getString),
        )
        fillTheWindow()
        showCurrent()
        for (other in everyone) if (other.key != account.key) addOther(other)
        addWay(plus(), R.string.account_menu_add, events::add)
        rest.addView(rule())
        val gear = icon(R.drawable.account_manage, MaterialR.attr.colorOnSurfaceVariant)
        addWay(gear, R.string.account_menu_manage, events::manage, last = true)
        write(R.id.account_menu_server, account.url.toUri().host)
        write(R.id.account_menu_version, "OpenKeep " + BuildConfig.VERSION_NAME)
        root.findViewById<View>(R.id.account_menu_close).setOnClickListener { dismiss() }
        move()
    }

    /**
     * Has the list fold as in the reference: the rows and their card in a fifth of a second, what
     * is around the card in the time the platform takes, which cuts off a card that grows.
     */
    private fun move() {
        root.findViewById<ViewGroup>(R.id.account_menu_rows).layoutTransition =
            LayoutTransition().apply { setDuration(FOLD_MS) }
        for (id in listOf(R.id.account_menu_column, R.id.account_menu_page)) root
            .findViewById<ViewGroup>(id)
            .layoutTransition =
            LayoutTransition().apply { enableTransitionType(LayoutTransition.CHANGING) }
        bar.layoutTransition = LayoutTransition()
    }

    /** Says at the top who is signed in while the card that does so is not at its place. */
    private fun raise(on: Boolean) {
        root.findViewById<View>(R.id.account_menu_small).isInvisible = !on
        root.findViewById<View>(R.id.account_menu_title).isInvisible = !on
        val color = if (on) context.themeColor(MaterialR.attr.colorSurfaceContainerHigh) else 0
        bar.setBackgroundColor(color)
    }

    /** Writes [text] at the foot of the page. */
    private fun write(@IdRes id: Int, text: String?) {
        val view: TextView = root.findViewById(id)
        view.keepType(12f)
        view.text = text
    }

    private fun fillTheWindow() {
        val window = checkNotNull(window)
        window.setLayout(MATCH_PARENT, MATCH_PARENT)
        val again = folded != null
        window.setWindowAnimations(
            when {
                card == null && again -> R.style.AccountMenu_Page_Again
                card == null -> R.style.AccountMenu_Page
                again -> R.style.AccountMenu_Card_Again
                else -> R.style.AccountMenu_Card
            }
        )
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, root).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        val scroll: NestedScrollView = root.findViewById(R.id.account_menu_scroll)
        scroll.setOnScrollChangeListener(
            NestedScrollView.OnScrollChangeListener { _, _, now, _, before ->
                if (now > 0 != before > 0) raise(now > 0)
            }
        )
        if (card != null) {
            keepClear(scroll, Insets.NONE)
            return float(card)
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = WindowInsetsCompat.Type.systemBars()
            keepClear(scroll, insets.getInsets(bars or WindowInsetsCompat.Type.displayCutout()))
            WindowInsetsCompat.CONSUMED
        }
    }

    /** Places what is on the page inside of what the system has [taken] at its edges. */
    private fun keepClear(scroll: View, taken: Insets) {
        val side = context.pixels(4f)
        // The reference takes 4 and 6 dp off without what is over a whole pixel, and puts 10 back.
        val density = context.resources.displayMetrics.density
        val over = context.pixels(10f) - (4 * density).toInt() - (6 * density).toInt()
        bar.updatePadding(taken.left + side, taken.top, taken.right + side)
        scroll.updatePadding(left = taken.left, right = taken.right)
        scroll.updateLayoutParams<ViewGroup.MarginLayoutParams> {
            topMargin = taken.top + context.pixels(48f) + over
        }
        root.findViewById<View>(R.id.account_menu_page).updatePadding(bottom = taken.bottom)
    }

    /** Has the page unroll as a [card] over the rest, which a tap beside it leads back to. */
    private fun float(card: View) {
        root.findViewById<View>(R.id.account_menu_veil).setOnClickListener { dismiss() }
        val least = context.resources.getDimensionPixelSize(R.dimen.account_menu_low)
        ViewCompat.setOnApplyWindowInsetsListener(card) { _, insets ->
            val taken = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            card.updateLayoutParams<ViewGroup.MarginLayoutParams> {
                topMargin = taken.top + context.pixels(60f)
                bottomMargin = if (taken.bottom < least) least else least + taken.bottom
            }
            insets
        }
        if (folded == null)
            card.startAnimation(AnimationUtils.loadAnimation(context, R.anim.account_menu_unroll))
    }

    private fun showCurrent() {
        root.describe(account, 20f, 14f, 68f)
        root.findViewById<TextView>(R.id.account_menu_name).apply {
            keepType(20f, 500, display = true)
            // The only text whose size the reference does not round to whole pixels.
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        }
        val small: TextView = root.findViewById(R.id.account_menu_small_letter)
        small.show(account, context.discIn(32f))
        root.findViewById<TextView>(R.id.account_menu_title).apply {
            keepType(14f, 500)
            text = account.address(everyone)
            contentDescription = context.getString(R.string.account_menu_signed_in, text)
        }
        root.findViewById<Button>(R.id.account_menu_online).apply {
            keepType(14f, 500)
            // Everything about the account itself is on the server: its name, its password, its
            // keys.
            setOnClickListener {
                val page = Intent(Intent.ACTION_VIEW, account.url.toUri())
                runCatching { context.startActivity(page) }
            }
        }
        mark.setImageDrawable(chevron())
        current.setOnClickListener { fold(rest.isVisible) }
        fold(folded == true)
        mark.drawable.jumpToCurrentState()
    }

    /** Hides all but the account in use, or shows it again. */
    private fun fold(on: Boolean) {
        rest.isVisible = !on
        mark.isActivated = !on
        current.end(above = true, below = on)
        tell()
        keep(on)
    }

    private fun chevron(): Drawable {
        val pill = icon(R.drawable.account_menu_pill, MaterialR.attr.colorSurfaceContainerHigh)
        val arrow = icon(R.drawable.account_menu_chevron, MaterialR.attr.colorOnSurface)
        return LayerDrawable(arrayOf(pill, arrow)).apply {
            // Without what is over a whole pixel, which leaves the arrow a trace taller than wide.
            val gap = (6 * context.resources.displayMetrics.density).toInt()
            setLayerInset(1, 0, gap, 0, gap)
        }
    }

    /** Has the ring around this row, for keyboards, go round the corners where the card ends. */
    private fun View.end(above: Boolean = false, below: Boolean = false) {
        val corner = resources.getDimension(R.dimen.account_menu_corner)
        val top = if (above) corner else 0f
        val bottom = if (below) corner else 0f
        FocusRingDrawable.findAndMutate(background)?.focusRingShapeAppearance =
            ShapeAppearanceModel.builder()
                .setTopLeftCornerSize(top)
                .setTopRightCornerSize(top)
                .setBottomLeftCornerSize(bottom)
                .setBottomRightCornerSize(bottom)
                .build()
    }

    /** Tells screen readers who is signed in and what a tap on that does. */
    private fun tell() {
        val open = rest.isVisible
        current.contentDescription =
            listOf(
                    context.signedInAs(account),
                    context.getString(
                        if (open) R.string.account_menu_open else R.string.account_menu_closed
                    ),
                    context.getString(
                        if (open) R.string.account_menu_fold else R.string.account_menu_unfold
                    ),
                )
                .joinToString("\n")
    }

    private fun addOther(other: Account) {
        val row = inflater.inflate(R.layout.account_menu_other, rest, false)
        row.describe(other, 14f, 12f, 40f)
        row.setOnClickListener {
            dismiss()
            events.choose(other)
        }
        row.end()
        rest.addView(row)
        rest.addView(rule())
    }

    /** Writes who [who] is in the views for it, in these sizes, and with a disc in [room] dp. */
    private fun View.describe(who: Account, name: Float, address: Float, room: Float) {
        val told = who.address(everyone)
        findViewById<TextView>(R.id.account_menu_name).apply {
            keepType(name, 500)
            text = who.name ?: told
        }
        findViewById<TextView>(R.id.account_menu_address).apply {
            keepType(address)
            text = told
            isVisible = who.name != null
        }
        findViewById<TextView>(R.id.account_menu_letter).show(who, context.discIn(room))
    }

    private fun addWay(
        icon: Drawable,
        @StringRes text: Int,
        act: () -> Unit,
        last: Boolean = false,
    ) {
        val row = inflater.inflate(R.layout.account_menu_way, rest, false)
        row.findViewById<ImageView>(R.id.account_menu_icon).setImageDrawable(icon)
        row.findViewById<TextView>(R.id.account_menu_text).apply {
            keepType(14f, 500)
            setText(text)
        }
        row.setOnClickListener {
            dismiss()
            act()
        }
        row.end(below = last)
        rest.addView(row)
    }

    private fun rule() =
        View(context).apply {
            setBackgroundColor(context.themeColor(MaterialR.attr.colorSurfaceContainer))
            layoutParams = ViewGroup.LayoutParams(MATCH_PARENT, context.pixels(2f))
        }

    private fun plus() =
        LayerDrawable(
            arrayOf(
                icon(R.drawable.board_circle, MaterialR.attr.colorSurfaceContainer),
                icon(R.drawable.account_add, colorPrimary),
            )
        )

    private fun icon(@DrawableRes id: Int, @AttrRes color: Int) =
        checkNotNull(AppCompatResources.getDrawable(context, id)).mutate().apply {
            setTint(context.themeColor(color))
        }

    private companion object {
        const val FOLD_MS = 200L
    }
}

/** The button to the account on the server, which says less when there is not the room for all. */
internal class AccountButton(context: Context, attrs: AttributeSet) :
    MaterialButton(context, attrs) {
    private val texts =
        listOf(R.string.account_menu_online, R.string.account_menu_online_short)
            .map(context::getString)

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val room =
            MeasureSpec.getSize(widthMeasureSpec) - compoundPaddingLeft - compoundPaddingRight
        val fitting = texts.firstOrNull { paint.measureText(it) <= room } ?: texts.last()
        if (text.toString() != fitting) text = fitting
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }
}

/** The foot of the page of the accounts. What does not fit side by side goes under each other. */
internal class AccountFoot(context: Context, attrs: AttributeSet) : LinearLayout(context, attrs) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val any = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
        val width =
            children.sumOf {
                it.measure(any, any)
                it.measuredWidth
            }
        orientation = if (width > MeasureSpec.getSize(widthMeasureSpec)) VERTICAL else HORIZONTAL
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }
}

/** The column on the page of the accounts, which is only so wide on a wide window. */
internal class AccountPage(context: Context, attrs: AttributeSet) : LinearLayout(context, attrs) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val room = MeasureSpec.getSize(widthMeasureSpec)
        val width = min(room, resources.getDimensionPixelSize(R.dimen.account_menu_width))
        val mode = MeasureSpec.getMode(widthMeasureSpec)
        super.onMeasure(MeasureSpec.makeMeasureSpec(width, mode), heightMeasureSpec)
    }
}

/** Shows the page of the accounts for as long as it is part of the composition. */
@Composable
internal fun ShowAccountMenu(
    account: Account,
    everyone: List<Account>,
    events: AccountEvents,
    close: () -> Unit,
) {
    val look = boardContext()
    val latest by rememberUpdatedState(events)
    var folded by rememberSaveable { mutableStateOf<Boolean?>(null) }
    val menu = remember {
        val current =
            object : AccountEvents {
                override fun choose(account: Account) = latest.choose(account)

                override fun add() = latest.add()

                override fun manage() = latest.manage()
            }
        AccountMenu(look, account, everyone, folded, { folded = it }, current)
    }
    ShowDialog(menu, close)
}
