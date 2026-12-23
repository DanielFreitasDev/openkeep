package dev.openkeep.android

import android.content.Context
import android.content.Intent
import android.graphics.drawable.BitmapDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.TextView
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContract
import androidx.annotation.StringRes
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.appcompat.widget.Toolbar
import androidx.core.view.WindowCompat
import androidx.core.view.children
import androidx.core.view.isVisible
import androidx.lifecycle.lifecycleScope
import androidx.viewpager.widget.PagerAdapter
import androidx.viewpager.widget.ViewPager
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** What the viewer leaves to the open note to do, which holds all that is yet to be saved. */
internal enum class PictureAct {
    Delete,
    Draw,
    Read,
}

/** Shows the pictures of a note, and answers what is to be done with which of them. */
internal class ViewPictures :
    ActivityResultContract<ViewPictures.From, Pair<PictureAct, String>?>() {
    class From(val note: String, val picture: String, val editable: Boolean)

    override fun createIntent(context: Context, input: From) =
        Intent(context, PhotoActivity::class.java)
            .putExtra(NOTE, input.note)
            .putExtra(PICTURE, input.picture)
            .putExtra(EDITABLE, input.editable)

    override fun parseResult(resultCode: Int, intent: Intent?): Pair<PictureAct, String>? {
        val act = intent?.action ?: return null
        return PictureAct.valueOf(act) to checkNotNull(intent.getStringExtra(PICTURE))
    }

    companion object {
        const val NOTE = "note"
        const val PICTURE = "picture"
        const val EDITABLE = "editable"
    }
}

/**
 * The pictures of a note, one at a time. As in the reference it is an activity of its own with the
 * library's action bar, which leaves along with the system's bars when a picture is tapped.
 */
class PhotoActivity : AppCompatActivity() {
    private lateinit var account: Account
    private lateinit var pager: PhotoPager
    private val pages = Pages()
    private var pictures = emptyList<JSONObject>()

    /** The picture to begin with. */
    private var first: String? = null

    /** Whether the picture shows without the bars. */
    private var alone = false
    private var asking: AlertDialog? = null

    private val editable by lazy { intent.getBooleanExtra(ViewPictures.EDITABLE, false) }
    private val picture
        get() = pictures.getOrNull(pager.currentItem)

    override fun onCreate(savedInstanceState: Bundle?) {
        val dark = isDark
        setTheme(if (dark) R.style.PhotoTheme_Dark else R.style.PhotoTheme_Light)
        theme.dress(dark)
        layoutInflater.factory2 = BoardFactory
        supportRequestWindowFeature(AppCompatDelegate.FEATURE_SUPPORT_ACTION_BAR_OVERLAY)
        // The system may have ended the app behind it, and brings back only what was on top.
        if (savedInstanceState != null) runBlocking { KeepFonts.await(applicationContext) }
        super.onCreate(savedInstanceState)
        WindowCompat.getInsetsController(window, window.decorView).run {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
        setContentView(R.layout.photos)
        supportActionBar?.setDisplayHomeAsUpEnabled(true)
        title = null
        first =
            savedInstanceState?.getString(ViewPictures.PICTURE)
                ?: intent.getStringExtra(ViewPictures.PICTURE)

        pager = findViewById(R.id.photos)
        pager.pageMargin = pixels(32f)
        pager.photo = { picture?.let { pages.photo(it.id) } }
        pager.addOnPageChangeListener(
            object : ViewPager.SimpleOnPageChangeListener() {
                override fun onPageSelected(position: Int) {
                    show()
                    if (exploredByTouch()) say(title)
                }

                override fun onPageScrolled(position: Int, offset: Float, pixels: Int) {
                    if (offset == 0f) pages.fitAllBut(picture?.id)
                }
            }
        )
        @Suppress("DEPRECATION")
        pager.setOnSystemUiVisibilityChangeListener { if (it == 0 && alone) showAlone(false) }
        showAlone(savedInstanceState?.getBoolean(ALONE) == true)
        // From Android 13 on the system closes the reference's viewer without asking it.
        if (Build.VERSION.SDK_INT < 33)
            onBackPressedDispatcher.addCallback { if (alone) showAlone(false) else finish() }

        // The window slides in with its title and its menu already in place.
        pager.viewTreeObserver.addOnPreDrawListener(
            object : ViewTreeObserver.OnPreDrawListener {
                override fun onPreDraw(): Boolean {
                    if (pictures.isEmpty()) return false
                    pager.viewTreeObserver.removeOnPreDrawListener(this)
                    return true
                }
            }
        )
        lifecycleScope.launch {
            account =
                withContext(Dispatchers.IO) { Account.restore(applicationContext) }
                    ?: return@launch finish()
            mediaChanges.collect { load() }
        }
        if (savedInstanceState?.getBoolean(ASKING) == true) askToDelete()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(ViewPictures.PICTURE, picture?.id ?: first)
        outState.putBoolean(ALONE, alone)
        outState.putBoolean(ASKING, asking?.isShowing == true)
    }

    override fun onDestroy() {
        asking?.dismiss()
        super.onDestroy()
    }

    private suspend fun load() {
        val note = intent.getStringExtra(ViewPictures.NOTE)
        val next =
            withContext(Dispatchers.IO) { account.db.notes().find { it.id == note } }
                ?.rows("attachments")
                // What is drawn on an empty page opens on that page.
                ?.filter { it.optString("kind") == "image" || it.photo != null }
        if (next.isNullOrEmpty()) return finish()
        val now = picture?.id ?: first
        pictures = next
        if (pager.adapter == null) pager.adapter = pages else pages.notifyDataSetChanged()
        val place = next.indexOfFirst { it.id == now }
        if (place >= 0) pager.setCurrentItem(place, false)
        show()
    }

    /** Has the action bar tell of the picture that shows. */
    private fun show() {
        title = getString(R.string.photo_count, pager.currentItem + 1, pictures.size)
        invalidateOptionsMenu()
    }

    @Suppress("DEPRECATION")
    private fun say(text: CharSequence) = pager.announceForAccessibility(text)

    /** Shows the picture with nothing around it, or the bars again. */
    // The library's action bar comes and goes with these flags, not with what replaced them.
    @Suppress("DEPRECATION")
    private fun showAlone(on: Boolean) {
        alone = on && !exploredByTouch()
        val under =
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        val hidden =
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_FULLSCREEN or
                View.SYSTEM_UI_FLAG_IMMERSIVE
        pager.systemUiVisibility = if (alone) under or hidden else under
    }

    override fun onTitleChanged(title: CharSequence?, color: Int) {
        super.onTitleChanged(title, color)
        // The bar makes this view for its first title.
        findViewById<Toolbar>(androidx.appcompat.R.id.action_bar)
            ?.children
            ?.filterIsInstance<TextView>()
            ?.forEach { it.keepType(22f, display = true) }
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.photo, menu)
        return true
    }

    override fun onPrepareOptionsMenu(menu: Menu): Boolean {
        val picture = picture
        menu.findItem(R.id.photo_draw).run {
            isVisible = editable && picture?.optString("mime") in drawn
            setTitle(
                if (picture?.photo == null) R.string.photo_add_drawing else R.string.ed_edit_drawing
            )
        }
        menu.findItem(R.id.photo_words).isVisible = editable && picture?.reading != null
        menu.findItem(R.id.photo_send).isVisible = editable
        menu.findItem(R.id.photo_delete).isVisible = editable
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        val picture = picture
        when (item.itemId) {
            android.R.id.home -> finish()
            R.id.photo_draw -> {
                answer(PictureAct.Draw)
                @Suppress("DEPRECATION")
                overridePendingTransition(
                    androidx.appcompat.R.anim.abc_fade_in,
                    androidx.appcompat.R.anim.abc_fade_out,
                )
            }
            R.id.photo_words -> {
                val problem = unreadable(picture)
                if (problem == null) answer(PictureAct.Read) else tell(problem)
            }
            R.id.photo_copy -> picture?.let(::copy)
            R.id.photo_send -> picture?.let(::send)
            R.id.photo_delete -> askToDelete()
            else -> return super.onOptionsItemSelected(item)
        }
        return true
    }

    private fun answer(act: PictureAct) {
        val id = picture?.id ?: return
        setResult(RESULT_OK, Intent(act.name).putExtra(ViewPictures.PICTURE, id))
        finish()
    }

    /** Has [use] do something with a copy of [picture] that other apps can read. */
    private fun hand(picture: JSONObject, use: (Uri) -> Unit) =
        lifecycleScope.launch {
            val copy =
                withContext(Dispatchers.IO) {
                    sharedCopy(this@PhotoActivity, account.file(picture), picture.optString("mime"))
                }
            use(copy)
        }

    private fun copy(picture: JSONObject) =
        hand(picture) {
            if (!clip(it, picture.optString("mime"))) tell(R.string.photo_copied, 4000)
        }

    private fun send(picture: JSONObject) = hand(picture) { sendPicture(it, R.string.share) }

    private fun askToDelete() {
        asking =
            MaterialAlertDialogBuilder(BoardContext(this, isDark), R.style.PhotoDialog)
                .setMessage(R.string.photo_delete)
                .setPositiveButton(R.string.delete) { _, _ -> answer(PictureAct.Delete) }
                .setNegativeButton(R.string.cancel, null)
                .show()
                .apply { dress() }
    }

    private fun tell(@StringRes text: Int, time: Int = NOTICE_MS) =
        Snackbar.make(findViewById(R.id.photo_notices), text, time).show()

    /** The picture that shows and those next to it. */
    private inner class Pages : PagerAdapter() {
        private inner class Page(val view: View, val loading: Job)

        private val pages = mutableMapOf<String, Page>()

        fun photo(id: String): PhotoView? = pages[id]?.view?.findViewById(R.id.photo)

        /** Shows the whole of the other pictures again: they are out of sight. */
        fun fitAllBut(id: String?) {
            for (other in pages.keys) if (other != id) photo(other)?.reset()
        }

        override fun getCount() = pictures.size

        override fun isViewFromObject(view: View, item: Any) = pages[item]?.view === view

        override fun getItemPosition(item: Any) =
            pictures.indexOfFirst { it.id == item }.takeIf { it >= 0 } ?: POSITION_NONE

        override fun instantiateItem(container: ViewGroup, position: Int): Any {
            val picture = pictures[position]
            val view = layoutInflater.inflate(R.layout.photo, container, false)
            val photo = view.findViewById<PhotoView>(R.id.photo)
            photo.tapped = { showAlone(!alone) }
            photo.held = { hand(picture) { photo.drag(it, picture.optString("mime")) } }
            container.addView(view)
            pages[picture.id] = Page(view, lifecycleScope.launch { load(picture, view, photo) })
            return picture.id
        }

        private suspend fun load(picture: JSONObject, view: View, photo: PhotoView) {
            val side = resources.displayMetrics.run { minOf(widthPixels, heightPixels) }
            val file = account.file(picture)
            val bitmap = withContext(Dispatchers.IO) { readPicture(file, side) }
            view.findViewById<View>(R.id.photo_error).isVisible = bitmap == null
            if (bitmap == null) return
            // A pixel of the file is as large as one of a screen of medium density.
            bitmap.density = DisplayMetrics.DENSITY_MEDIUM
            photo.picture = BitmapDrawable(resources, bitmap)
            view.findViewById<View>(R.id.photo_blank).isVisible = false
        }

        override fun destroyItem(container: ViewGroup, position: Int, item: Any) {
            val page = pages.remove(item) ?: return
            page.loading.cancel()
            container.removeView(page.view)
        }
    }

    private companion object {
        const val ALONE = "alone"
        const val ASKING = "asking"

        /** The types of pictures that can be drawn on. */
        val drawn = setOf("image/png", "image/jpg", "image/jpeg")
    }
}
