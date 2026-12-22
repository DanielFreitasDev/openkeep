package dev.openkeep.android

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.ui.layout.layout
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.text.font.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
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
 * A text style the way the reference's TextViews draw it: Google Sans Text (or Google Sans
 * when [display]) at [size] sp, with font padding, so line boxes reach the font's bounding
 * box like TextView's. The OFL fallback has a much taller bounding box, so it gets the
 * provider font's line box (1.252 em plus 0.234 em of padding spread over the line) instead.
 * Views round the sizes named in themes to whole pixels: 14 sp is 37 px at 420 dpi, not 36.75.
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
    val provided = if (display) KeepFonts.display else KeepFonts.text
    val family = provided ?: if (display) OpenKeepSans else OpenKeepSansText
    return TextStyle(
        fontFamily = family,
        fontWeight = FontWeight(weight),
        fontSize = whole(size),
        lineHeight =
            if (lineHeight != null) whole(lineHeight)
            else if (provided != null) TextUnit.Unspecified else whole(size * 1.252f),
        letterSpacing = tracking.em,
        fontFeatureSettings = if (contextual) null else "'calt' 0",
        platformStyle = PlatformTextStyle(includeFontPadding = provided != null),
        lineHeightStyle =
            if (provided != null && lineHeight == null) null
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

/** The reference's text roles, resolved from its themes and measured on screen. */
internal object KeepType {
    val cardTitle
        @Composable @ReadOnlyComposable get() = keepStyle(16f, 500, contextual = false)

    /** Draw it with [KeepText], which spaces the lines like the reference's cards. */
    val cardBody
        @Composable @ReadOnlyComposable get() = keepStyle(14f, contextual = false)

    val section
        @Composable @ReadOnlyComposable get() = keepStyle(12f, 500, tracking = 0.00833f)

    val chip
        @Composable @ReadOnlyComposable get() = keepStyle(12f, tracking = 0.0333f)

    val search
        @Composable @ReadOnlyComposable get() = keepStyle(16f, lineHeight = 24f)

    val drawer
        @Composable @ReadOnlyComposable get() = keepStyle(14f, 500, lineHeight = 20f)

    val editorTitle
        @Composable @ReadOnlyComposable get() = keepStyle(24f, display = true, contextual = false)

    val editorBody
        @Composable @ReadOnlyComposable get() = keepStyle(16f, contextual = false)

    val sheetItem
        @Composable @ReadOnlyComposable get() = keepStyle(16f)
}

/** Material roles on the reference's families: Google Sans for display, headline and large
 * titles; Google Sans Text for the rest. Sizes and line heights stay Material 3's. */
internal fun Density.keepTypography(): Typography {
    val base = Typography()
    fun TextStyle.on(display: Boolean) =
        keepStyle(fontSize.value, fontWeight?.weight ?: 400, display, lineHeight.value)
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
    return if (dark)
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
}

val colors = "default coral peach sand mint sage fog storm dusk blossom clay chalk".split(" ")
/** Background themes in the reference's order; the artwork is OpenKeep's own (BackgroundArt). */
val art = listOf("none", "groceries", "food", "music", "travel", "recipes", "notes", "places", "video", "celebration")

/** The Web client's palette tints for background thumbnails (light, dark). */
internal val artThumb =
    mapOf(
        "groceries" to (0xffe3f0d4 to 0xff2f3b2a),
        "food" to (0xfffbe0d6 to 0xff3f2e2a),
        "music" to (0xffdbe6ee to 0xff2b343c),
        "recipes" to (0xfffcd9c2 to 0xff40301f),
        "notes" to (0xfffdf0c2 to 0xff3d3622),
        "places" to (0xffdcead0 to 0xff2c3a28),
        "travel" to (0xffcfe9f6 to 0xff243644),
        "video" to (0xfffde2c3 to 0xff40321f),
        "celebration" to (0xfffcd2cd to 0xff432a28),
    )

/** Sheet fill on the reference: the note's color, or surface at tonal elevation 1 (5 % tint). */
@Composable
internal fun sheetColor(note: JSONObject?): Color =
    if (note != null && note.optString("color", "default") != "default") noteColor(note)
    else MaterialTheme.colorScheme.surfaceContainerLow // Material 3's modal sheet, as in Keep

@Composable
fun noteColor(note: JSONObject): Color {
    val index = colors.indexOf(note.optString("color"))
    if (index <= 0) return MaterialTheme.colorScheme.surface
    val palette =
        if (MaterialTheme.colorScheme.surface.luminance() > .5f)
            "ffffff faafa8 f39f76 fff8b8 e2f6d3 b4ddd3 d4e4ed aeccdc d3bfdb f6e2dd e9e3d4 efeff1"
        else "202124 77172e 692b17 7c4a03 264d3b 0c625d 256377 284255 472e5b 6c394f 4b443a 232427"
    return Color(android.graphics.Color.parseColor("#" + palette.split(" ")[index]))
}

@Composable
fun Background(note: JSONObject) {
    // Drawn like the Web client: the original line art, 80 dp, 4 dp from the bottom end.
    val drawing = BackgroundArt[note.optString("background")] ?: return
    Box(Modifier.fillMaxSize().padding(4.dp), contentAlignment = Alignment.BottomEnd) {
        Icon(
            drawing,
            null,
            Modifier.size(80.dp),
            tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = .25f),
        )
    }
}

/**
 * Card body text laid out like the reference's: Google Sans Text metrics truncated to whole
 * pixels (first baseline 1.105 em below the top, lines 0.966 + 0.286 em apart, 0.381 em of room
 * under the last baseline). Measured on the reference at 14 sp. Compose places its own lines,
 * then this shifts them onto that grid.
 */
@Composable
internal fun KeepText(
    text: String,
    style: TextStyle,
    modifier: Modifier = Modifier,
    color: Color = Color.Unspecified,
    maxLines: Int = Int.MAX_VALUE,
    overflow: androidx.compose.ui.text.style.TextOverflow =
        androidx.compose.ui.text.style.TextOverflow.Clip,
    textDecoration: androidx.compose.ui.text.style.TextDecoration? = null,
) {
    val density = LocalDensity.current
    val measurer = androidx.compose.ui.text.rememberTextMeasurer()
    val sizePx = with(density) { style.fontSize.toPx() }
    val baseline = kotlin.math.floor(1.105f * sizePx)
    val linePitch = kotlin.math.floor(0.966f * sizePx) + kotlin.math.floor(0.286f * sizePx)
    val below = kotlin.math.floor(0.381f * sizePx)
    val composeStyle =
        remember(style, linePitch, density) {
            style.copy(
                lineHeight = with(density) { linePitch.toSp() },
                platformStyle = PlatformTextStyle(includeFontPadding = false),
                lineHeightStyle =
                    LineHeightStyle(LineHeightStyle.Alignment.Proportional, LineHeightStyle.Trim.None),
            )
        }
    val (top, bottom) =
        remember(composeStyle, density) {
            val laid = measurer.measure("Hg", composeStyle)
            (baseline - laid.firstBaseline) to (below - (laid.size.height - laid.firstBaseline))
        }
    Text(
        text,
        modifier.layout { measurable, constraints ->
            val p = measurable.measure(constraints)
            val height = kotlin.math.round(p.height + top + bottom).toInt().coerceAtLeast(0)
            layout(p.width, height) { p.place(0, kotlin.math.round(top).toInt()) }
        },
        color = color,
        style = composeStyle,
        maxLines = maxLines,
        overflow = overflow,
        textDecoration = textDecoration,
    )
}
