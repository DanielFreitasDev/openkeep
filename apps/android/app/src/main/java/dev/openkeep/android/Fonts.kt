package dev.openkeep.android

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Typeface
import android.os.ParcelFileDescriptor
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.core.provider.FontRequest
import androidx.core.provider.FontsContractCompat
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The reference app asks the Google Play services font provider for Google Sans Text and Google
 * Sans. OpenKeep asks the same provider, so devices with Play services render the same files with
 * the same metrics. The files are not redistributable: OpenKeep never bundles or copies them, it
 * only reads the descriptors the provider hands out for this run. Devices without the provider keep
 * the bundled OFL Google Sans, whose vertical bounds are set to the provider's so that lines are as
 * tall (see docs/parity/FONTS.md).
 */
internal object KeepFonts {
    /** Google Sans Text when the provider answered, otherwise null. */
    var text: FontFamily? = null
        private set

    /** Google Sans when the provider answered, otherwise null. */
    var display: FontFamily? = null
        private set

    /** The provider's faces for the View system, keyed "family/weight". */
    private var typefaces: Map<String, Typeface> = emptyMap()

    private val bundled = HashMap<String, Typeface>()

    /** The face the views of the board and the note fields write with. */
    @SuppressLint("ResourceType") // A font can be read like any raw resource.
    fun face(context: Context, weight: Int, display: Boolean = false): Typeface {
        val family = if (display) "Google Sans" else "Google Sans Text"
        typefaces["$family/$weight"]?.let {
            return it
        }
        return bundled.getOrPut("$family/$weight") {
            // Typeface.Builder reads variable fonts from files only. An update may bring another.
            val file = File(context.cacheDir, "google_sans.ttf")
            val updated =
                context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
            if (file.lastModified() < updated)
                context.resources.openRawResource(R.font.google_sans).use { font ->
                    file.outputStream().use { font.copyTo(it) }
                }
            Typeface.Builder(file)
                .setFontVariationSettings("'wght' $weight, 'opsz' ${if (display) 18 else 17}")
                .build() ?: Typeface.DEFAULT
        }
    }

    @Volatile private var loaded = false

    /** Every activity that can be the first one to show has to wait for this. */
    suspend fun await(context: Context) {
        withTimeoutOrNull(PATIENCE_MS) { runInterruptible(Dispatchers.IO) { load(context) } }
    }

    @Synchronized
    private fun load(context: Context) {
        if (loaded) return
        loaded = true
        val c = context.applicationContext
        val faces = HashMap<String, Typeface>()
        fun family(name: String): FontFamily? {
            val fonts =
                listOf(400, 500, 700).map { weight ->
                    val fd = open(c, name, weight) ?: return null
                    runCatching {
                        faces["$name/$weight"] = Typeface.Builder(fd.fileDescriptor).build()
                    }
                    Font(fd, FontWeight(weight))
                }
            return FontFamily(fonts)
        }
        text = family("Google Sans Text")
        display = family("Google Sans")
        typefaces = faces
    }

    private fun open(c: Context, family: String, weight: Int): ParcelFileDescriptor? {
        val request =
            FontRequest(
                "com.google.android.gms.fonts",
                "com.google.android.gms",
                "name=$family&weight=$weight",
                R.array.font_provider_certs,
            )
        val result = runCatching { FontsContractCompat.fetchFonts(c, null, request) }.getOrNull()
        if (result?.statusCode != FontsContractCompat.FontFamilyResult.STATUS_OK) return null
        val info = result.fonts?.firstOrNull { it.resultCode == 0 } ?: return null
        return runCatching { c.contentResolver.openFileDescriptor(info.uri, "r") }.getOrNull()
    }

    private const val PATIENCE_MS = 1500L
}
