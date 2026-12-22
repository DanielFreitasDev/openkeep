package dev.openkeep.android

import android.content.Context
import android.graphics.Typeface
import android.os.ParcelFileDescriptor
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.core.provider.FontRequest
import androidx.core.provider.FontsContractCompat

/**
 * The reference app asks the Google Play services font provider for Google Sans Text and
 * Google Sans. OpenKeep asks the same provider, so devices with Play services render the
 * same files with the same metrics. The files are not redistributable: OpenKeep never
 * bundles or copies them, it only reads the descriptors the provider hands out for this
 * run. Devices without the provider keep the bundled OFL Google Sans.
 */
internal object KeepFonts {
    /** Google Sans Text when the provider answered, otherwise null. */
    var text: FontFamily? = null
        private set

    /** Google Sans when the provider answered, otherwise null. */
    var display: FontFamily? = null
        private set

    /** View-system faces for the note fields, keyed "family/weight". */
    var typefaces: Map<String, Typeface> = emptyMap()
        private set

    @Volatile private var loaded = false

    /** Blocking; call off the main thread before the first frame. Idempotent. */
    @Synchronized
    fun load(context: Context) {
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
}
