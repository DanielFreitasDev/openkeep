package dev.openkeep.android

import android.view.View
import android.view.ViewGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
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
