package dev.openkeep.android

import android.view.View
import android.view.ViewGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCompositionContext
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.platform.rememberNestedScrollInteropConnection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.findViewTreeLifecycleOwner
import androidx.lifecycle.findViewTreeViewModelStoreOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog

/**
 * A modal sheet as Keep shows it: a Material Components [BottomSheetDialog], whose window
 * enters 20 % lower and fades in over 400 ms, dims what is behind to 32 % and follows the drag
 * and predictive back gestures. [content] composes inside it with the caller's composition
 * locals; leaving the composition plays the dialog's exit animation.
 */
@Composable
internal fun KeepSheet(onDismissRequest: () -> Unit, color: Color, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val host = androidx.compose.ui.platform.LocalView.current
    val parent = rememberCompositionContext()
    val currentContent by rememberUpdatedState(content)
    val currentColor by rememberUpdatedState(color)
    val dismiss by rememberUpdatedState(onDismissRequest)
    val dialog = remember {
        BottomSheetDialog(context, R.style.SheetTheme).apply {
            val view = ComposeView(context).apply {
                setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindow)
                setParentCompositionContext(parent)
                setContent {
                    Surface(
                        Modifier.fillMaxWidth().nestedScroll(rememberNestedScrollInteropConnection()),
                        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
                        color = currentColor,
                    ) { Box(Modifier.navigationBarsPadding()) { currentContent() } }
                }
            }
            setContentView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            // The Compose tree needs the owners Compose looks up on its root view.
            window?.decorView?.let { decor ->
                decor.setViewTreeLifecycleOwner(host.findViewTreeLifecycleOwner())
                decor.setViewTreeViewModelStoreOwner(host.findViewTreeViewModelStoreOwner())
                decor.setViewTreeSavedStateRegistryOwner(host.findViewTreeSavedStateRegistryOwner())
            }
            behavior.state = BottomSheetBehavior.STATE_EXPANDED
            behavior.skipCollapsed = true
            setOnCancelListener { dismiss() }
        }
    }
    DisposableEffect(dialog) {
        dialog.show()
        dialog.window?.let { window ->
            androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
            @Suppress("DEPRECATION")
            window.navigationBarColor = android.graphics.Color.TRANSPARENT
            if (android.os.Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        }
        // The Compose surface draws the sheet; the Material container stays transparent.
        dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)?.background = null
        onDispose { dialog.dismiss() }
    }
}

/**
 * Keep's alert dialog, a MaterialAlertDialog, rebuilt to its measurements: the window takes
 * AppCompat's minimum width (95 % of a phone's width) less 24 dp on each side, 24 dp padding,
 * 16 dp under the title, a button bar with 14 dp above and below, level 3 shadow; its window
 * fades in while scaling from 80 % over 400 ms and dims to 32 %. Use [DialogButton]s.
 */
@Composable
internal fun KeepAlertDialog(
    onDismissRequest: () -> Unit,
    confirmButton: @Composable () -> Unit,
    dismissButton: (@Composable () -> Unit)? = null,
    title: (@Composable () -> Unit)? = null,
    text: (@Composable () -> Unit)? = null,
) {
    val configuration = androidx.compose.ui.platform.LocalConfiguration.current
    val portrait = configuration.screenWidthDp < configuration.screenHeightDp
    // abc_dialog_min_width_minor / _major for phones, sw600dp and sw720dp.
    val fraction = when {
        configuration.smallestScreenWidthDp >= 720 -> if (portrait) .72f else .45f
        configuration.smallestScreenWidthDp >= 600 -> if (portrait) .8f else .55f
        else -> if (portrait) .95f else .65f
    }
    // AppCompat sizes the window in whole pixels; Keep's panel is that width less 128 px at
    // 420 dpi (48.76 dp), centered: 898 of 1080 px, measured.
    val density = androidx.compose.ui.platform.LocalDensity.current
    val windowPx = androidx.compose.ui.platform.LocalWindowInfo.current.containerSize.width
    val width = with(density) { ((windowPx * fraction).toInt() - 48.76.dp.roundToPx()).toDp() }
    androidx.compose.material3.BasicAlertDialog(
        onDismissRequest = onDismissRequest,
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false),
    ) {
        KeepDialogWindow()
        val theme = androidx.compose.material3.MaterialTheme.colorScheme
        Surface(
            Modifier.width(width),
            shape = RoundedCornerShape(28.dp),
            color = theme.surfaceContainerHigh,
            shadowElevation = 6.dp,
        ) {
            androidx.compose.foundation.layout.Column {
                androidx.compose.foundation.layout.Column(
                    Modifier.padding(start = 24.dp, top = 24.dp, end = 24.dp)
                ) {
                    title?.let {
                        androidx.compose.runtime.CompositionLocalProvider(
                            androidx.compose.material3.LocalContentColor provides theme.onSurface,
                            androidx.compose.material3.LocalTextStyle provides
                                androidx.compose.material3.MaterialTheme.typography.headlineSmall,
                        ) { it() }
                        androidx.compose.foundation.layout.Spacer(Modifier.height(16.dp))
                    }
                    text?.let {
                        androidx.compose.runtime.CompositionLocalProvider(
                            androidx.compose.material3.LocalContentColor provides theme.onSurfaceVariant,
                            // Keep's dialog message renders as 14.25 sp: its three lines of
                            // "Delete note?" match to the pixel only at that size.
                            androidx.compose.material3.LocalTextStyle provides
                                androidx.compose.material3.MaterialTheme.typography.bodyMedium
                                    .copy(fontSize = 14.25.sp),
                        ) { it() }
                    }
                }
                androidx.compose.foundation.layout.Row(
                    Modifier.align(androidx.compose.ui.Alignment.End)
                        .padding(top = 14.dp, bottom = 14.dp, end = 24.dp),
                    horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(8.dp),
                ) {
                    dismissButton?.invoke()
                    confirmButton()
                }
            }
        }
    }
}

/** A text button with MaterialAlertDialog's metrics: 16 dp sides in a 49.5 dp tall bar slot. */
@Composable
internal fun DialogButton(
    onClick: () -> Unit,
    enabled: Boolean = true,
    content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit,
) {
    androidx.compose.material3.TextButton(
        onClick,
        Modifier.heightIn(min = 49.5.dp),
        enabled = enabled,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp),
        content = content,
    )
}

/** Gives the enclosing Compose dialog window Keep's alert dialog motion and dim. */
@Composable
private fun KeepDialogWindow() {
    val view = androidx.compose.ui.platform.LocalView.current
    val window = remember(view) {
        generateSequence(view as View?) { it.parent as? View }
            .firstNotNullOfOrNull { (it as? androidx.compose.ui.window.DialogWindowProvider)?.window }
    }
    DisposableEffect(window) {
        window?.setWindowAnimations(com.google.android.material.R.style.MaterialAlertDialog_Material3_Animation)
        window?.setDimAmount(0.32f)
        onDispose {}
    }
}

