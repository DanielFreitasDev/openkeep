package dev.openkeep.android

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.core.graphics.toColorInt
import org.json.JSONObject

// The bundled OFL variable font has the Text (opsz 17) and display (opsz 18) designs. It is
// the fallback for devices without the Play services font provider (see KeepFonts).
@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
private fun googleSans(opticalSize: Float): FontFamily {
    fun face(weight: FontWeight) =
        Font(
            R.font.google_sans,
            weight = weight,
            variationSettings =
                FontVariation.Settings(
                    FontVariation.weight(weight.weight),
                    FontVariation.Setting("opsz", opticalSize),
                ),
        )
    return FontFamily(face(FontWeight.Normal), face(FontWeight.Medium), face(FontWeight.Bold))
}

internal val OpenKeepSans = googleSans(18f)
internal val OpenKeepSansText = googleSans(17f)

/**
 * A text style the way the reference's TextViews draw it: Google Sans Text (or Google Sans when
 * [display]) at [size] sp, with font padding, so line boxes reach the font's bounding box like
 * TextView's. Views round the sizes named in themes to whole pixels: 14 sp is 37 px at 420 dpi, not
 * 36.75.
 */
internal fun Density.keepStyle(
    size: Float,
    weight: Int = 400,
    display: Boolean = false,
    lineHeight: Float? = null,
    tracking: Float = 0f,
    contextual: Boolean = true,
): TextStyle {
    fun whole(sp: Float) = (sp.sp.toPx() + .5f).toInt().coerceAtLeast(1).toSp()
    val family =
        if (display) KeepFonts.display ?: OpenKeepSans else KeepFonts.text ?: OpenKeepSansText
    return TextStyle(
        fontFamily = family,
        fontWeight = FontWeight(weight),
        fontSize = whole(size),
        lineHeight = if (lineHeight == null) TextUnit.Unspecified else whole(lineHeight),
        letterSpacing = tracking.em,
        fontFeatureSettings = if (contextual) null else "'calt' 0",
        platformStyle = PlatformTextStyle(includeFontPadding = true),
        lineHeightStyle =
            if (lineHeight == null) null
            else LineHeightStyle(LineHeightStyle.Alignment.Proportional, LineHeightStyle.Trim.None),
    )
}

@Composable
@ReadOnlyComposable
internal fun keepStyle(
    size: Float,
    weight: Int = 400,
    display: Boolean = false,
    lineHeight: Float? = null,
    tracking: Float = 0f,
    contextual: Boolean = true,
) = LocalDensity.current.keepStyle(size, weight, display, lineHeight, tracking, contextual)

/** The reference spaces the letters of its 12 sp text a little wider, in em. */
internal const val CAPTION_TRACKING = .00833333f

/**
 * Material roles on the reference's families: Google Sans for display, headline and large titles;
 * Google Sans Text for the rest. Sizes and line heights stay Material 3's.
 */
internal fun Density.keepTypography(): Typography {
    val base = Typography()
    fun TextStyle.on(display: Boolean) =
        keepStyle(
            fontSize.value,
            fontWeight?.weight ?: 400,
            display,
            lineHeight.value,
            tracking =
                when (fontSize.value) {
                    12f -> CAPTION_TRACKING
                    11f -> .00909091f
                    else -> 0f
                },
        )
    return base.copy(
        displayLarge = base.displayLarge.on(true),
        displayMedium = base.displayMedium.on(true),
        displaySmall = base.displaySmall.on(true),
        headlineLarge = base.headlineLarge.on(true),
        headlineMedium = base.headlineMedium.on(true),
        headlineSmall = base.headlineSmall.on(true),
        titleLarge = base.titleLarge.on(true),
        titleMedium = base.titleMedium.on(false),
        titleSmall = base.titleSmall.on(false),
        bodyLarge = base.bodyLarge.on(false),
        bodyMedium = base.bodyMedium.on(false),
        bodySmall = base.bodySmall.on(false),
        labelLarge = base.labelLarge.on(false),
        labelMedium = base.labelMedium.on(false),
        labelSmall = base.labelSmall.on(false),
    )
}

@Composable
internal fun openKeepColors(dark: Boolean): ColorScheme {
    if (android.os.Build.VERSION.SDK_INT >= 31) {
        val context = LocalContext.current
        return if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
    }
    return fixedColors(dark)
}

/** The app's colors on a device that has none of its own to give. */
internal fun fixedColors(dark: Boolean): ColorScheme =
    if (dark)
        darkColorScheme(
            primary = Color(0xffa8c7fa),
            onPrimary = Color(0xff062e6f),
            primaryContainer = Color(0xff0842a0),
            onPrimaryContainer = Color(0xffd3e3fd),
            secondary = Color(0xff7fcfff),
            onSecondary = Color(0xff003355),
            secondaryContainer = Color(0xff004a77),
            onSecondaryContainer = Color(0xffc2e7ff),
            background = Color(0xff131314),
            onBackground = Color(0xffe3e3e3),
            surface = Color(0xff131314),
            surfaceBright = Color(0xff37393b),
            surfaceDim = Color(0xff131314),
            onSurface = Color(0xffe3e3e3),
            onSurfaceVariant = Color(0xffc4c7c5),
            surfaceContainer = Color(0xff1e1f20),
            surfaceContainerLow = Color(0xff1b1b1b),
            surfaceContainerLowest = Color(0xff0e0e0e),
            surfaceContainerHigh = Color(0xff282a2c),
            surfaceContainerHighest = Color(0xff333537),
            outline = Color(0xff8e918f),
            outlineVariant = Color(0xff747775),
        )
    else
        lightColorScheme(
            primary = Color(0xff0b57d0),
            onPrimary = Color.White,
            primaryContainer = Color(0xffd3e3fd),
            onPrimaryContainer = Color(0xff041e49),
            secondary = Color(0xff00639b),
            onSecondary = Color.White,
            secondaryContainer = Color(0xffc2e7ff),
            onSecondaryContainer = Color(0xff001d35),
            background = Color.White,
            onBackground = Color(0xff1f1f1f),
            surface = Color.White,
            surfaceBright = Color.White,
            surfaceDim = Color(0xffd3dbe5),
            onSurface = Color(0xff1f1f1f),
            onSurfaceVariant = Color(0xff444746),
            surfaceContainer = Color(0xfff0f4f9),
            surfaceContainerLow = Color(0xfff8fafd),
            surfaceContainerLowest = Color.White,
            surfaceContainerHigh = Color(0xffe9eef6),
            surfaceContainerHighest = Color(0xffdde3ea),
            outline = Color(0xff747775),
            outlineVariant = Color(0xffc4c7c5),
        )

val colors = "default coral peach sand mint sage fog storm dusk blossom clay chalk".split(" ")
/** Keep's backgrounds in its order. The drawings themselves are OpenKeep's own. */
val art =
    listOf(
        "none",
        "groceries",
        "food",
        "music",
        "travel",
        "recipes",
        "notes",
        "places",
        "video",
        "celebration",
    )

/** What Keep fills a note with that has one of its backgrounds, by day and by night. */
private val artPalette =
    mapOf(
        "groceries" to (0xfff8f2e1 to 0xff364b6d),
        "food" to (0xffffe8df to 0xff3a5c63),
        "music" to (0xffb9d6ec to 0xff383838),
        "travel" to (0xffbddff2 to 0xff103259),
        "recipes" to (0xffffcdb2 to 0xff511c22),
        "notes" to (0xffffe498 to 0xff382c63),
        "places" to (0xfff9f1ed to 0xff583a4f),
        "video" to (0xffffe1b4 to 0xff424459),
        "celebration" to (0xffff756b to 0xff382d50),
    )

/** The fill that comes with a background, or null for none. */
internal fun artTint(name: String, dark: Boolean): Int? =
    artPalette[name]?.let { (day, night) -> (if (dark) night else day).toInt() }

/** The color of the lines in a small picture of a background. */
internal fun artInk(dark: Boolean): Int = (if (dark) 0xb3e8eaed else 0x9e202124).toInt()

private val lightPalette =
    "ffffff faafa8 f39f76 fff8b8 e2f6d3 b4ddd3 d4e4ed aeccdc d3bfdb f6e2dd e9e3d4 efeff1".split(" ")
private val darkPalette =
    "202124 77172e 692b17 7c4a03 264d3b 0c625d 256377 284255 472e5b 6c394f 4b443a 232427".split(" ")

/** The fill of a note in this color, or null for the default one. */
internal fun noteTint(color: String, dark: Boolean): Int? {
    val index = colors.indexOf(color)
    if (index <= 0) return null
    return ("#" + (if (dark) darkPalette else lightPalette)[index]).toColorInt()
}

/** The color of a note whose background hides it, or null when it shows or there is none. */
internal fun JSONObject.hiddenColor(): String? =
    optString("color").takeIf { colors.indexOf(it) > 0 && optString("background") in artPalette }

/** The fill of a note, or null for the usual one. Its background hides the color it has. */
internal fun noteTint(note: JSONObject, dark: Boolean): Int? =
    artTint(note.optString("background"), dark) ?: noteTint(note.optString("color"), dark)
