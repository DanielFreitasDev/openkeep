package dev.openkeep.android

import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

/** Board glyphs on a 24 dp canvas. Keep the optical bounds independent of the touch target. */
internal object BoardIcons {
    private fun glyph(name: String, path: String) =
        ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
            .addPath(
                PathParser().parsePathString(path).toNodes(),
                pathFillType = PathFillType.EvenOdd,
                fill = SolidColor(Color.Black),
            )
            .build()

    private const val trashCan =
        "M9 3h6v1h5v2h-1v13c0 1.1-.9 2-2 2H7c-1.1 0-2-.9-2-2V6H4V4h5z M7 6h10v13H7z"
    val trash = glyph("Trash", trashCan + "M9 8h2v9H9z M13 8h2v9h-2z")
    val draw =
        glyph(
            "Draw",
            "M8.975 20Q8.55 20.1 8.225 19.775T8 19.025L8.775 15.25l3.95 3.95z " +
                "M9.75 14.125l8.625-8.625q.5-.5 1.1875-.5t1.1875.5l1.75 1.75q.5.5.5 1.1875t-.5 1.1875l-8.625 8.625z " +
                "M5.95 19q-2.5-.125-3.725-1.05T1 15.275q0-1.625 1.3375-2.6375T6.05 11.425q.975-.075 1.4625-.3125T8 10.45q0-.65-.7375-.975T4.825 9L5 7q2.575.2 3.7875 1.0375T10 10.45q0 1.325-.9625 2.075T6.2 13.425q-1.6.125-2.4.5875T3 15.275q0 .875.7 1.2625T6.05 17Z",
        )
}
