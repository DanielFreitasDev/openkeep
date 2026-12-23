package dev.openkeep.android

import android.app.Dialog
import android.content.Context
import android.view.View
import android.widget.TextView
import androidx.activity.compose.LocalActivity
import androidx.appcompat.app.AlertDialog
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionContext
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCompositionContext
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.findViewTreeLifecycleOwner
import androidx.lifecycle.findViewTreeViewModelStoreOwner
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import androidx.savedstate.findViewTreeSavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import com.google.android.material.dialog.MaterialAlertDialogBuilder

/**
 * An alert dialog of the class Keep's are, shown for as long as it is composed. Any button closes
 * it, and so do Back and a tap outside; [close] hears of all of them. [content] takes the place of
 * a [message] where words alone will not do.
 */
@Composable
internal fun KeepDialog(
    title: String?,
    confirm: String,
    act: () -> Unit,
    close: () -> Unit,
    message: String? = null,
    decline: String? = stringResource(R.string.cancel),
    refuse: () -> Unit = {},
    enabled: Boolean = true,
    content: (@Composable () -> Unit)? = null,
) {
    val context = boardContext()
    val host = LocalView.current
    val parent = rememberCompositionContext()
    val acting by rememberUpdatedState(act)
    val refusing by rememberUpdatedState(refuse)
    val shown by rememberUpdatedState(content)
    val dialog = remember {
        MaterialAlertDialogBuilder(context)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton(confirm) { _, _ -> acting() }
            .setNegativeButton(decline) { _, _ -> refusing() }
            .apply {
                if (content != null)
                    setView(
                        composeView(context, host, parent) {
                            CompositionLocalProvider(
                                LocalContentColor provides
                                    MaterialTheme.colorScheme.onSurfaceVariant,
                                LocalTextStyle provides MaterialTheme.typography.bodyMedium,
                            ) {
                                Box(Modifier.padding(horizontal = 24.dp)) { shown?.invoke() }
                            }
                        }
                    )
            }
            .create()
    }
    ShowDialog(dialog, close)
    SideEffect {
        dialog.setMessage(message)
        dialog.getButton(AlertDialog.BUTTON_POSITIVE)?.isEnabled = enabled
    }
}

/** Shows [dialog] until this leaves the composition. [close] runs when it goes by itself. */
@Composable
internal fun ShowDialog(dialog: Dialog, close: () -> Unit) {
    val closing by rememberUpdatedState(close)
    DisposableEffect(dialog) {
        dialog.setOnDismissListener { closing() }
        dialog.show()
        (dialog as? AlertDialog)?.dress()
        onDispose {
            dialog.setOnDismissListener(null)
            dialog.dismiss()
        }
    }
}

/** Sets a dialog that is showing in Keep's type. */
internal fun AlertDialog.dress() {
    findViewById<TextView>(androidx.appcompat.R.id.alertTitle)?.keepType(24f, display = true)
    findViewById<TextView>(android.R.id.message)?.keepType(14f)
    getButton(AlertDialog.BUTTON_POSITIVE)?.keepType(14f, 500)
    getButton(AlertDialog.BUTTON_NEGATIVE)?.keepType(14f, 500)
}

/** The context for the app's own views here, in the colors of the composition around it. */
@Composable
internal fun boardContext(): BoardContext {
    val activity = checkNotNull(LocalActivity.current)
    val dark = MaterialTheme.colorScheme.surface.luminance() < .5f
    return remember(activity, dark) { BoardContext(activity, dark) }
}

/** A view for a window of its own that composes [content] as part of [host]'s composition. */
internal fun composeView(
    context: Context,
    host: View,
    parent: CompositionContext,
    content: @Composable () -> Unit,
) =
    ComposeView(context).apply {
        setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnDetachedFromWindow)
        setParentCompositionContext(parent)
        setViewTreeLifecycleOwner(host.findViewTreeLifecycleOwner())
        setViewTreeViewModelStoreOwner(host.findViewTreeViewModelStoreOwner())
        setViewTreeSavedStateRegistryOwner(host.findViewTreeSavedStateRegistryOwner())
        setContent(content)
    }
