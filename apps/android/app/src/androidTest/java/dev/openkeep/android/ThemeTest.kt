package dev.openkeep.android

import android.content.Context
import android.os.Build
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.test.platform.app.InstrumentationRegistry
import com.google.android.material.R as MaterialR
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/** The app is part views and part Compose; both have to draw with the same colors. */
class ThemeTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    private val roles: List<Pair<Int, ColorScheme.() -> Color>> =
        listOf(
            androidx.appcompat.R.attr.colorPrimary to { primary },
            MaterialR.attr.colorOnPrimary to { onPrimary },
            MaterialR.attr.colorPrimaryContainer to { primaryContainer },
            MaterialR.attr.colorOnPrimaryContainer to { onPrimaryContainer },
            MaterialR.attr.colorSecondary to { secondary },
            MaterialR.attr.colorOnSecondary to { onSecondary },
            MaterialR.attr.colorSecondaryContainer to { secondaryContainer },
            MaterialR.attr.colorOnSecondaryContainer to { onSecondaryContainer },
            android.R.attr.colorBackground to { background },
            MaterialR.attr.colorOnBackground to { onBackground },
            MaterialR.attr.colorSurface to { surface },
            MaterialR.attr.colorSurfaceBright to { surfaceBright },
            MaterialR.attr.colorSurfaceDim to { surfaceDim },
            MaterialR.attr.colorOnSurface to { onSurface },
            MaterialR.attr.colorOnSurfaceVariant to { onSurfaceVariant },
            MaterialR.attr.colorSurfaceContainer to { surfaceContainer },
            MaterialR.attr.colorSurfaceContainerLow to { surfaceContainerLow },
            MaterialR.attr.colorSurfaceContainerLowest to { surfaceContainerLowest },
            MaterialR.attr.colorSurfaceContainerHigh to { surfaceContainerHigh },
            MaterialR.attr.colorSurfaceContainerHighest to { surfaceContainerHighest },
            MaterialR.attr.colorOutline to { outline },
            MaterialR.attr.colorOutlineVariant to { outlineVariant },
        )

    private fun compare(views: Context, scheme: ColorScheme) {
        for ((attribute, color) in roles) {
            val name = context.resources.getResourceEntryName(attribute)
            assertEquals(
                name,
                "%08x".format(scheme.color().toArgb()),
                "%08x".format(views.themeColor(attribute)),
            )
        }
    }

    @Test
    fun theAppsOwnColorsAreTheSame() {
        for (dark in listOf(false, true)) compare(
            BoardContext(context, dark, dynamic = false),
            fixedColors(dark),
        )
    }

    @Test
    fun theDevicesColorsAreTheSame() {
        assumeTrue(Build.VERSION.SDK_INT >= 31)
        compare(BoardContext(context, dark = false), dynamicLightColorScheme(context))
        compare(BoardContext(context, dark = true), dynamicDarkColorScheme(context))
    }
}
