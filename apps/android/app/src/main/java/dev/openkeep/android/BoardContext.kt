package dev.openkeep.android

import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import android.graphics.Typeface
import android.os.Build
import android.util.AttributeSet
import android.util.TypedValue
import android.util.TypedValue.COMPLEX_UNIT_SP
import android.view.ContextThemeWrapper
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.annotation.AttrRes
import androidx.annotation.ColorInt
import androidx.appcompat.widget.AppCompatCheckedTextView
import androidx.appcompat.widget.AppCompatImageView
import androidx.core.widget.TextViewCompat
import com.google.android.material.R as MaterialR
import com.google.android.material.button.MaterialButton
import com.google.android.material.chip.Chip
import com.google.android.material.color.MaterialColors
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import com.google.android.material.textview.MaterialTextView
import kotlin.math.roundToInt

/**
 * The context of the app's views: Material's theme in the app's own colors, light or dark as the
 * app's setting says. [dynamic] lays the device's colors over them where it has any.
 */
internal class BoardContext(base: Context, val dark: Boolean, dynamic: Boolean = true) :
    ContextThemeWrapper(base, boardTheme(dark)) {

    init {
        theme.dress(dark, dynamic)
    }

    private val inflater by lazy {
        LayoutInflater.from(baseContext).cloneInContext(this).apply { factory2 = BoardFactory }
    }

    override fun getSystemService(name: String): Any? =
        if (name == LAYOUT_INFLATER_SERVICE) inflater else super.getSystemService(name)
}

/** Whether the device shows in the dark. The launcher does then, and so do the widgets on it. */
internal val Context.isNight: Boolean
    get() {
        val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return night == Configuration.UI_MODE_NIGHT_YES
    }

/** Whether the app shows in the dark: as its own setting says, or else like the device. */
internal val Context.isDark: Boolean
    get() {
        val mode = Account.prefs(this).getInt("mode", 0)
        return if (mode == 0) isNight else mode == 2
    }

internal fun boardTheme(dark: Boolean) =
    if (dark) R.style.BoardTheme_Dark else R.style.BoardTheme_Light

/** Lays over a [boardTheme] what both have in common, and the device's own colors if [dynamic]. */
internal fun Resources.Theme.dress(dark: Boolean, dynamic: Boolean = true) {
    applyStyle(R.style.BoardCommon, true)
    if (!dynamic || Build.VERSION.SDK_INT < 31) return
    applyStyle(
        if (dark) MaterialR.style.ThemeOverlay_Material3Expressive_DynamicColors_Dark
        else MaterialR.style.ThemeOverlay_Material3Expressive_DynamicColors_Light,
        true,
    )
    applyStyle(R.style.BoardDynamic, true)
}

@ColorInt
internal fun Context.themeColor(@AttrRes attribute: Int): Int =
    MaterialColors.getColor(this, attribute, "OpenKeep")

/** The gray, or in the dark the white, that the reference sets product names in. */
internal val BoardContext.lockupColor
    @ColorInt get() = if (dark) 0xffffffff.toInt() else 0xff474747.toInt()

/** [dp] in the whole pixels Views round their dimensions to. */
internal fun Context.pixels(dp: Float) = (dp * resources.displayMetrics.density).roundToInt()

/**
 * Whether keys and screen readers get to what is in here. They do not get to what lies under an
 * open screen, although it may still show.
 */
internal var ViewGroup.reachable: Boolean
    get() = descendantFocusability != ViewGroup.FOCUS_BLOCK_DESCENDANTS
    set(on) {
        importantForAccessibility =
            if (on) View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
            else View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        descendantFocusability =
            if (on) ViewGroup.FOCUS_BEFORE_DESCENDANTS else ViewGroup.FOCUS_BLOCK_DESCENDANTS
    }

/**
 * What an AppCompat activity does for its layouts and this app's activity does not: it puts
 * Material's views in place of the platform's. Menus and dialogs inflate layouts that need it. Text
 * also gets the app's font, which no style can name.
 */
internal object BoardFactory : LayoutInflater.Factory2 {
    override fun onCreateView(
        parent: View?,
        name: String,
        context: Context,
        attrs: AttributeSet,
    ): View? =
        when (name) {
            "TextView" ->
                if (context.isInSans && !attrs.areOfTheSystem(context)) SansText(context, attrs)
                else MaterialTextView(context, attrs)
            "Button",
            MaterialButton::class.java.name -> MaterialButton(context, attrs).inSans()
            "CheckedTextView" -> AppCompatCheckedTextView(context, attrs)
            "ImageView" -> AppCompatImageView(context, attrs)
            // Material's pickers of a date and a time have these.
            Chip::class.java.name -> SansChip(context, attrs).inSans()
            TextInputEditText::class.java.name -> TextInputEditText(context, attrs).inSans()
            TextInputLayout::class.java.name -> SansBox(context, attrs)
            else -> null
        }

    override fun onCreateView(name: String, context: Context, attrs: AttributeSet) =
        onCreateView(null, name, context, attrs)
}

/** A text view that stays in the app's font whatever its text appearances ask for. */
internal class SansText(context: Context, attrs: AttributeSet? = null) :
    MaterialTextView(context, attrs) {
    private var face: Typeface? = null

    fun wear(typeface: Typeface) {
        face = typeface
        setTypeface(typeface)
    }

    // Also runs in the constructors above this one, before there is a face.
    override fun setTypeface(typeface: Typeface?) = super.setTypeface(face ?: sans(typeface))
}

/** A chip as wide as its text is in the app's font. Its drawable knows only the style's own. */
private class SansChip(context: Context, attrs: AttributeSet) : Chip(context, attrs) {
    override fun getSuggestedMinimumWidth(): Int {
        var width = chipStartPadding + textStartPadding + textEndPadding + chipEndPadding
        width += paint.measureText(text.toString())
        if (isChipIconVisible && chipIcon != null || isCheckedIconVisible && isChecked)
            width += iconStartPadding + chipIconSize + iconEndPadding
        if (isCloseIconVisible) width += closeIconStartPadding + closeIconSize + closeIconEndPadding
        val widest = if (maxWidth > 0) maxWidth else Int.MAX_VALUE
        return width.roundToInt().coerceIn(minimumWidth, widest)
    }
}

/** The box around a text field, with its hint and its error in the app's font. */
private class SansBox(context: Context, attrs: AttributeSet) : TextInputLayout(context, attrs) {
    init {
        typeface = KeepFonts.face(context, 400)
    }

    // The error's style would set it back to its own font.
    override fun setError(error: CharSequence?) {
        super.setError(error)
        findViewById<TextView>(MaterialR.id.textinput_error)?.inSans()
    }
}

private val Context.isInSans
    get() = TypedValue().let { theme.resolveAttribute(R.attr.boardSans, it, true) && it.data != 0 }

/**
 * Whether these belong to a layout of the system's own, such as a tip or the bar over a selected
 * text. Those keep the system's font, as in the reference. Before Android 10 there is no telling.
 */
private fun AttributeSet.areOfTheSystem(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < 29) return false
    val layout = Resources.getAttributeSetSourceResId(this)
    return layout != 0 && context.resources.getResourcePackageName(layout) == "android"
}

private fun <T : TextView> T.inSans() = apply { typeface = sans(typeface) }

/**
 * The app's face for text that a style wants in [asked]: as heavy as that and, as in the
 * reference's type scale, Google Sans from 22 sp up and Google Sans Text below.
 */
private fun TextView.sans(asked: Typeface?): Typeface {
    val large = TypedValue.applyDimension(COMPLEX_UNIT_SP, 22f, resources.displayMetrics)
    val medium = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    val weight =
        when {
            asked == null -> 400
            asked.isBold -> 700
            asked == medium || Build.VERSION.SDK_INT >= 28 && asked.weight == 500 -> 500
            else -> 400
        }
    return KeepFonts.face(context, weight, display = textSize >= large)
}

/**
 * Sets this view's type like the reference's themes: Google Sans Text (or Google Sans when
 * [display]) at [size] sp rounded to whole pixels. A [style] is put on top of the face, which has
 * none of its own. The View twin of [keepStyle].
 */
internal fun TextView.keepType(
    size: Float,
    weight: Int = 400,
    display: Boolean = false,
    tracking: Float = 0f,
    contextual: Boolean = true,
    style: Int = Typeface.NORMAL,
) {
    val plain = KeepFonts.face(context, weight, display)
    val face = if (style == Typeface.NORMAL) plain else Typeface.create(plain, style)
    val pixels =
        TypedValue.applyDimension(COMPLEX_UNIT_SP, size, resources.displayMetrics).roundToInt()
    keepLineHeight {
        if (this is SansText) wear(face) else typeface = face
        setTextSize(TypedValue.COMPLEX_UNIT_PX, pixels.toFloat())
    }
    letterSpacing = tracking
    fontFeatureSettings = if (contextual) null else "calt off"
}

/** A view keeps a line height as what it adds to the font's own, which a new font changes. */
private inline fun TextView.keepLineHeight(change: () -> Unit) {
    val height = if (lineSpacingExtra == 0f) 0 else lineHeight
    change()
    if (height > 0) TextViewCompat.setLineHeight(this, height)
}
