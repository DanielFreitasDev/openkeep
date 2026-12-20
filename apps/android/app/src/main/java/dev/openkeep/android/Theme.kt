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
import androidx.compose.ui.unit.dp
import org.json.JSONObject

internal fun openKeepColors(dark: Boolean): ColorScheme =
    if (dark)
        darkColorScheme(
            primary = Color(0xff97ddcc),
            onPrimary = Color(0xff143b34),
            primaryContainer = Color(0xff245349),
            onPrimaryContainer = Color(0xffbcf1e1),
            surface = Color(0xff232c2a),
            onSurface = Color(0xffe6ede9),
            onSurfaceVariant = Color(0xffb9c9c3),
            surfaceContainer = Color(0xff293936),
            background = Color(0xff182220),
            outlineVariant = Color(0xff465850),
        )
    else
        lightColorScheme(
            primary = Color(0xff226452),
            onPrimary = Color.White,
            primaryContainer = Color(0xffcaeadd),
            onPrimaryContainer = Color(0xff123b30),
            surface = Color(0xfffffdf6),
            onSurface = Color(0xff243b33),
            onSurfaceVariant = Color(0xff50655e),
            surfaceContainer = Color(0xffe8eee3),
            background = Color(0xfff0f1e8),
            outline = Color(0xff677b73),
            outlineVariant = Color(0xffccd8ce),
        )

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
