package dev.openkeep.android

import android.util.Log
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.ui.graphics.toArgb
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assume
import org.junit.Test

/**
 * Lab tool: logs the device's dynamic Material You roles so captured pixels of the reference app
 * can be mapped to roles. Runs only with `-e palette true`.
 */
class PaletteDump {
    @Test
    fun logDynamicRoles() {
        Assume.assumeTrue(InstrumentationRegistry.getArguments().getString("palette") == "true")
        val c = InstrumentationRegistry.getInstrumentation().targetContext
        fun dump(name: String, s: ColorScheme) {
            for (m in ColorScheme::class.java.declaredMethods) {
                if (!m.name.startsWith("get") || m.parameterCount != 0) continue
                val v = m.invoke(s) as? Long ?: continue
                val argb = androidx.compose.ui.graphics.Color(v.toULong()).toArgb()
                Log.i(
                    "PaletteDump",
                    "$name ${m.name.removePrefix("get-").removePrefix("get")
                    .substringBefore('-')} #%08x"
                        .format(argb),
                )
            }
        }
        dump("light", dynamicLightColorScheme(c))
        dump("dark", dynamicDarkColorScheme(c))
        if (android.os.Build.VERSION.SDK_INT >= 34)
            for (f in android.R.color::class.java.fields) if (
                f.name.startsWith("system_") &&
                    !f.name.contains("accent") &&
                    !f.name.contains("neutral")
            )
                Log.i("PaletteDump", "system ${f.name} #%08x".format(c.getColor(f.getInt(null))))
    }

    @Test
    fun probeFontProvider() {
        Assume.assumeTrue(InstrumentationRegistry.getArguments().getString("palette") == "true")
        val c = InstrumentationRegistry.getInstrumentation().targetContext
        val info =
            c.packageManager.getPackageInfo(
                "com.google.android.gms",
                android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES,
            )
        val certs =
            info.signingInfo!!.signingCertificateHistory.map {
                android.util.Base64.encodeToString(it.toByteArray(), android.util.Base64.NO_WRAP)
            }
        certs.forEachIndexed { i, s -> Log.i("PaletteDump", "cert$i $s") }
        for (query in
            listOf(
                "name=Google Sans Text&weight=400",
                "Google Sans Text",
                "Google Sans",
                "name=Google Sans&weight=400",
                "name=Product Sans&weight=400",
                "Product Sans",
            )) {
            val request =
                androidx.core.provider.FontRequest(
                    "com.google.android.gms.fonts",
                    "com.google.android.gms",
                    query,
                    certs.map { listOf(android.util.Base64.decode(it, 0)) },
                )
            val result = androidx.core.provider.FontsContractCompat.fetchFonts(c, null, request)
            Log.i(
                "PaletteDump",
                "font '$query' status=${result.statusCode} " +
                    (result.fonts?.joinToString { f ->
                        val size =
                            c.contentResolver.openFileDescriptor(f.uri, "r")?.use { it.statSize }
                                ?: -1
                        val sha =
                            c.contentResolver.openInputStream(f.uri)?.use {
                                java.security.MessageDigest.getInstance("SHA-256")
                                    .digest(it.readBytes())
                                    .take(6)
                                    .joinToString("") { b -> "%02x".format(b) }
                            } ?: "?"
                        "${f.resultCode}:${f.uri}:w${f.weight}:i${f.isItalic}:ttc${f.ttcIndex}:${size}B:$sha"
                    } ?: "none"),
            )
        }
    }
}
