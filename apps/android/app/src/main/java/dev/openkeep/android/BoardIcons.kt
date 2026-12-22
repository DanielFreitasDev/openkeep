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

    val sort = glyph("Sort", "M8 5.825V13h2V5.825l2.575 2.575L14 7 9 2 4 7l1.425 1.4z " +
        "M15 22L10 17 11.425 15.6 14 18.175V11H16V18.175L18.575 15.6 20 17z")
    val compact = glyph("Compact", "M3 2h18v2H3z M3 8h18v2H3z M3 14h18v2H3z M3 20h18v2H3z")
    val bulb = glyph("Notes", "M12 2C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26C17.81 13.47 19 11.38 19 9C19 5.14 15.86 2 12 2z " +
        "M10 16v-2.3l-.85-.6C7.8 12.16 7 10.63 7 9c0-2.76 2.24-5 5-5s5 2.24 5 5c0 1.63-.8 3.16-2.15 4.1l-.85.6V16z " +
        "M9 20h6v1c0 .55-.45 1-1 1h-4c-.55 0-1-.45-1-1z")
    private const val archiveBox = "M6 3c-.47 0-.88.21-1.16.55L3.46 5.23C3.17 5.57 3 6.02 3 6.5V19c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6.5c0-.48-.17-.93-.46-1.27l-1.39-1.68C18.88 3.21 18.47 3 18 3z " +
        "M5 8h14v11H5z M5.42 6l.82-1h11.52l.83 1z"
    val archive = glyph("Archive", archiveBox + "M8 13.5l1.41-1.41L11 13.67V10h2v3.67l1.59-1.59L16 13.5l-4 4z")
    val unarchive = glyph("Unarchive", archiveBox + "M12 9.5l4 4-1.4 1.42-1.6-1.6v4.17h-2v-4.17l-1.6 1.6L8 13.5z")
    private const val trashCan = "M9 3h6v1h5v2h-1v13c0 1.1-.9 2-2 2H7c-1.1 0-2-.9-2-2V6H4V4h5z M7 6h10v13H7z"
    val trash = glyph("Trash", trashCan + "M9 8h2v9H9z M13 8h2v9h-2z")
    val purge = glyph("Purge", trashCan + "M8 9.91L9.41 8.5 12 11.09l2.59-2.59L16 9.91l-2.59 2.59L16 15.09l-1.41 1.41L12 13.91l-2.59 2.59L8 15.09l2.59-2.59z")
    val restore = glyph("Restore", "M.8 10.95L5 15.16l4.21-4.21-1.42-1.41-1.75 1.76C6.39 7.76 9.37 5 13 5c3.87 0 7 3.13 7 7s-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9C8.24 3 4.36 6.69 4.03 11.37L2.21 9.54z " +
        "M14 7.42H12v5.7l4.55 2.27.9-1.78L14 11.88z")
    private const val bell = "M12 2.5c.83 0 1.5.67 1.5 1.5v.68C16.37 5.36 18 7.93 18 11v6h2v2H4v-2h2v-6c0-3.08 1.64-5.64 4.5-6.32V4c0-.83.67-1.5 1.5-1.5z " +
        "M8 17h8v-6c0-2.48-1.51-4.5-4-4.5S8 8.52 8 11z M10 20h4c0 1.1-.9 2-2 2s-2-.9-2-2z"
    val reminders = glyph("Reminders", bell)
    val addReminder = glyph("AddReminder", bell + "M11 9h2v2h2v2h-2v2h-2v-2H9v-2h2z")
    val text = glyph("Text", "M2 4h13v3h-5v13H7V7H2z M13 9h9v3h-3v8h-3v-8h-3z")
    val microphone = glyph("Microphone", "M12 14q-1.25 0-2.125-.875T9 11V5q0-1.25.875-2.125T12 2t2.125.875T15 5v6q0 1.25-.875 2.125T12 14Z " +
        "M11 5q0-.425.2875-.7125Q11.575 4 12 4t.7125.2875Q13 4.575 13 5v6q0 .425-.2875.7125T12 12t-.7125-.2875T11 11z " +
        "M11 21v-3.075Q8.4 17.575 6.7 15.6T5 11h2q0 2.075 1.4625 3.5375T12 16t3.5375-1.4625T17 11h2q0 2.625-1.7 4.6T13 17.925V21Z")
    val draw = glyph("Draw", "M8.975 20Q8.55 20.1 8.225 19.775T8 19.025L8.775 15.25l3.95 3.95z " +
        "M9.75 14.125l8.625-8.625q.5-.5 1.1875-.5t1.1875.5l1.75 1.75q.5.5.5 1.1875t-.5 1.1875l-8.625 8.625z " +
        "M5.95 19q-2.5-.125-3.725-1.05T1 15.275q0-1.625 1.3375-2.6375T6.05 11.425q.975-.075 1.4625-.3125T8 10.45q0-.65-.7375-.975T4.825 9L5 7q2.575.2 3.7875 1.0375T10 10.45q0 1.325-.9625 2.075T6.2 13.425q-1.6.125-2.4.5875T3 15.275q0 .875.7 1.2625T6.05 17Z")
    private const val square = "M5 3h14c1.1 0 2 .9 2 2v14c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2V5c0-1.1.9-2 2-2z"
    val image = glyph("Image", square + "M5 5h14v14H5z M6 17l3-4 2 2.72L14 12l4 5z")
    val checklist = glyph("Checklist", "M5 3h14q.825 0 1.4125.5875T21 5v14q0 .825-.5875 1.4125T19 21H5q-.825 0-1.4125-.5875T3 19V5q0-.825.5875-1.4125T5 3z" + "M6.35 11.95L10.6 16.2 17.65 9.15 16.25 7.75 10.6 13.4 7.75 10.55z")
}
