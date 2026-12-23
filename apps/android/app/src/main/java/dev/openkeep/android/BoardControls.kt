package dev.openkeep.android

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitLongPressOrCancellation
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.material3.ToggleFloatingActionButtonDefaults.animateIcon
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*

/**
 * Keep's create button: Material 3's FAB menu. The toggle button morphs from the 80 dp square into
 * the close circle and the items unfold in a stagger, both on the theme's motion scheme. The icon
 * swaps from add to close half-way, as Keep's does; a long press toggles it like a tap.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun BoxScope.CreateMenu(
    expanded: Boolean,
    change: (Boolean) -> Unit,
    create: (String) -> Unit,
) {
    val theme = MaterialTheme.colorScheme
    val prefs = Account.prefs(LocalContext.current)
    val scrim by
        animateFloatAsState(
            if (expanded) .6f else 0f,
            MaterialTheme.motionScheme.defaultEffectsSpec(),
            label = "Create scrim",
        )
    // Keep announces the button as "Create a note" whether its menu is open or not.
    val name = stringResource(R.string.create)
    val state =
        stringResource(if (expanded) R.string.search_expanded else R.string.search_collapsed)
    // The board sits inside the safe drawing area; Keep's scrim also dims the system bars.
    val bars = WindowInsets.safeDrawing
    if (scrim > 0f)
        Box(
            Modifier.layout { measurable, constraints ->
                    val l = bars.getLeft(this, layoutDirection)
                    val r = bars.getRight(this, layoutDirection)
                    val t = bars.getTop(this)
                    val b = bars.getBottom(this)
                    val placeable =
                        measurable.measure(
                            Constraints.fixed(
                                constraints.maxWidth + l + r,
                                constraints.maxHeight + t + b,
                            )
                        )
                    layout(constraints.maxWidth, constraints.maxHeight) { placeable.place(-l, -t) }
                }
                .graphicsLayer { alpha = scrim }
                .background(theme.scrim)
                .then(
                    if (expanded)
                        Modifier.clickable(interactionSource = null, indication = null) {
                            change(false)
                        }
                    else Modifier
                )
        )
    FloatingActionButtonMenu(
        expanded = expanded,
        modifier = Modifier.align(Alignment.BottomEnd).padding(bottom = 24.dp),
        button = {
            ToggleFloatingActionButton(
                checked = expanded,
                onCheckedChange = { open ->
                    when {
                        open && prefs.getBoolean("quick_text", false) -> create("text")
                        else -> change(open)
                    }
                },
                modifier =
                    Modifier.longPressOpens(expanded) { change(true) }
                        .semantics {
                            contentDescription = name
                            stateDescription = state
                        },
                containerSize = ToggleFloatingActionButtonDefaults.containerSize(80.dp),
                containerCornerRadius =
                    ToggleFloatingActionButtonDefaults.containerCornerRadius(16.dp),
            ) {
                val icon by remember {
                    derivedStateOf {
                        if (checkedProgress > .5f) KeepIcons.close else KeepIcons.create
                    }
                }
                Icon(
                    icon,
                    null,
                    Modifier.animateIcon(
                        { checkedProgress },
                        size = ToggleFloatingActionButtonDefaults.iconSize(36.dp, 36.dp),
                    ),
                )
            }
        },
    ) {
        listOf(
                CreateItem("image", R.string.image, KeepIcons.image, R.string.new_image_note),
                CreateItem("draw", R.string.draw, KeepIcons.drawing, R.string.new_drawing_note),
                CreateItem("audio", R.string.audio, KeepIcons.audio, R.string.new_audio_note),
                CreateItem("list", R.string.checklist, KeepIcons.list, R.string.new_list_note),
                CreateItem("text", R.string.text, KeepIcons.text, R.string.new_text_note),
            )
            .forEach { item ->
                FloatingActionButtonMenuItem(
                    onClick = {
                        change(false)
                        create(item.kind)
                    },
                    text = { Text(stringResource(item.name)) },
                    icon = { Icon(item.icon, stringResource(item.description)) },
                )
            }
    }
}

/**
 * Keep's button also opens on a long press. Watches the gesture without consuming it, so the
 * button's own toggle and its ripple behave as on a tap; once the press turns long it opens the
 * menu and swallows the release, which would otherwise toggle the menu shut again.
 */
private fun Modifier.longPressOpens(expanded: Boolean, open: () -> Unit) = composed {
    val haptics = LocalHapticFeedback.current
    val isOpen by rememberUpdatedState(expanded)
    val onOpen by rememberUpdatedState(open)
    pointerInput(Unit) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            if (isOpen || awaitLongPressOrCancellation(down.id) == null) return@awaitEachGesture
            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            onOpen()
            do {
                val event = awaitPointerEvent(PointerEventPass.Initial)
                event.changes.forEach { it.consume() }
            } while (event.changes.any { it.pressed })
        }
    }
}

/** One row of the create menu; [description] is the icon's spoken label, as in Keep. */
private data class CreateItem(
    val kind: String,
    val name: Int,
    val icon: ImageVector,
    val description: Int,
)
