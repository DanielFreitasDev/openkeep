package dev.openkeep.android

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

// The same OFL variable font contains the Text (17) and display (18) designs.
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

private fun TextStyle.forNotes() =
    copy(
        fontFamily = if (fontSize.value >= 18) OpenKeepSans else OpenKeepSansText,
        letterSpacing = 0.sp,
        fontFeatureSettings = "'calt' 0",
    )

internal val OpenKeepTypography =
    Typography().run {
        copy(
            displayLarge = displayLarge.forNotes(),
            displayMedium = displayMedium.forNotes(),
            displaySmall = displaySmall.forNotes(),
            headlineLarge = headlineLarge.forNotes(),
            headlineMedium = headlineMedium.forNotes(),
            headlineSmall = headlineSmall.forNotes(),
            titleLarge = titleLarge.forNotes(),
            titleMedium = titleMedium.forNotes(),
            titleSmall = titleSmall.forNotes(),
            bodyLarge = bodyLarge.forNotes(),
            bodyMedium = bodyMedium.forNotes(),
            bodySmall = bodySmall.forNotes(),
            labelLarge = labelLarge.forNotes(),
            labelMedium = labelMedium.forNotes().copy(letterSpacing = 0.1.sp),
            labelSmall = labelSmall.forNotes(),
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
val art =
    mapOf(
        "none" to Icons.Outlined.Block,
        "groceries" to Icons.Outlined.ShoppingCart,
        "food" to Icons.Outlined.Restaurant,
        "music" to Icons.Outlined.MusicNote,
        "recipes" to Icons.AutoMirrored.Outlined.MenuBook,
        "notes" to Icons.AutoMirrored.Outlined.Notes,
        "places" to Icons.Outlined.Place,
        "travel" to Icons.Outlined.Flight,
        "video" to Icons.Outlined.Movie,
        "celebration" to Icons.Outlined.Celebration,
    )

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
    val background = note.optString("background")
    val icon = art[background] ?: return
    if (background != "none")
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomEnd) {
            Icon(
                icon,
                null,
                Modifier.size(112.dp),
                tint = MaterialTheme.colorScheme.onSurface.copy(alpha = .08f),
            )
        }
}
