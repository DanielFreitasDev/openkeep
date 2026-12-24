package dev.openkeep.android

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.util.LruCache
import android.util.Patterns
import android.view.Gravity
import android.view.LayoutInflater
import android.view.Menu
import android.view.VelocityTracker
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.widget.PopupMenu
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.animation.doOnEnd
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.core.view.children
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.core.view.updateLayoutParams
import androidx.interpolator.view.animation.FastOutSlowInInterpolator
import com.bumptech.glide.Glide
import com.bumptech.glide.load.resource.bitmap.BitmapTransitionOptions
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONObject

private val addresses = Regex("""https?://[^\s<>"')\]]+""", RegexOption.IGNORE_CASE)

/** The most links of a note that get a card. */
private const val CARDS_MAX = 20

/** How many of the cards show until the others are asked for. */
private const val CARDS_SHOWN = 3

/** A link in the text of a note, with what its page says of itself. */
internal data class LinkCard(
    val url: String,
    val title: String? = null,
    val image: String? = null,
) {
    val site
        get() = url.toUri().host ?: url
}

/** The cards for the links in the text of an open note. */
internal class LinkCards(private val account: Account, private val note: String) {
    var shown by mutableStateOf(emptyList<LinkCard>())
        private set

    private var links = emptyList<String>()
    private val found = HashMap<String, LinkCard>()

    /** What tells that a link has no card on this device any more. */
    private fun mark(url: String) = "hidden-" + UUID.nameUUIDFromBytes("$note/$url".toByteArray())

    private fun show() {
        val wanted = links.filterNot { account.memory.getBoolean(mark(it), false) }
        shown = wanted.mapNotNull(found::get)
    }

    /** Follows the text of the note, which goes on being written. */
    suspend fun read(html: String) {
        links =
            addresses
                .findAll(decodeBody(html))
                .map { it.value.trimEnd('.', ',', ';', ':', '!', '?') }
                .distinct()
                .take(CARDS_MAX)
                .toList()
        for (url in links) known[url]?.let { found[url] = it }
        show()
        if (links.all(found::containsKey)) return
        delay(800)
        for (url in links) {
            if (url in found) continue
            // Without an answer the card only says where it leads, until the note opens again.
            found[url] =
                withContext(Dispatchers.IO) { look(url) }?.also { known.put(url, it) }
                    ?: LinkCard(url)
            show()
        }
    }

    /** What the server knows of [url]. It may still be fetching the page when first asked. */
    private suspend fun look(url: String): LinkCard? {
        repeat(3) { attempt ->
            if (attempt > 0) delay(2200)
            val path = "/api/link-previews?url=" + Uri.encode(url)
            val page =
                try {
                    JSONObject(account.request("GET", path))
                } catch (_: IOException) {
                    return null
                }
            if (page.optString("status") == "pending") return@repeat
            fun text(name: String) = page.optString(name).takeUnless { page.isNull(name) }
            return LinkCard(url, text("title"), text("imageUrl") ?: text("faviconUrl"))
        }
        return null
    }

    fun hide(urls: List<String>, on: Boolean = true) {
        account.memory.edit { for (url in urls) putBoolean(mark(url), on) }
        show()
    }

    private companion object {
        /** What the pages said, for every note that has the same links. */
        val known = LruCache<String, LinkCard>(200)
    }
}

/** The cards for the links of a note: a few of them, and all once somebody asks. */
internal class LinksRow(private val screen: EditorView, private val cards: List<LinkCard>) :
    RowList.Row("links") {
    override fun create(parent: ViewGroup): View =
        LayoutInflater.from(parent.context).inflate(R.layout.editor_links, parent, false)

    override fun bind(view: View) {
        val column = view.findViewById<LinearLayout>(R.id.editor_links)
        val before = column.children.associateBy { it.tag }
        val inflater = LayoutInflater.from(column.context)
        val now =
            cards.map { before[it.url] ?: inflater.inflate(R.layout.editor_link, column, false) }
        for (card in before.values) if (card !in now) column.removeView(card)
        now.forEachIndexed { index, card ->
            if (card.parent == null) column.addView(card, index)
            bind(card, cards[index])
        }
        show(view, fade = before.keys.containsAll(cards.map { it.url }))
        view.findViewById<View>(R.id.editor_links_more).setOnClickListener {
            if (column.motion?.isStarted == true) return@setOnClickListener
            screen.allLinks = !screen.allLinks
            show(view, fade = true)
        }
        view.findViewById<View>(R.id.editor_links_remove).setOnClickListener {
            remove(cards.map { it.url })
        }
    }

    override fun clear(view: View) {
        val column = view.findViewById<LinearLayout>(R.id.editor_links)
        column.motion?.cancel()
        column.motion = null
        column.tag = null
        column.removeAllViews()
        column.updateLayoutParams { height = 0 }
    }

    /** Has the list be as long as what it shows. A card that comes or goes may [fade]. */
    private fun show(view: View, fade: Boolean) {
        val context = view.context
        val column = view.findViewById<LinearLayout>(R.id.editor_links)
        val all = screen.allLinks
        val count = if (all) cards.size else minOf(cards.size, CARDS_SHOWN)
        column.children.forEachIndexed { index, card -> card.show(index < count, fade) }
        column.stretch((context.resources.displayMetrics.density * CARD_DP).toInt() * count) {
            // Whoever listens to the screen goes on with the first of the cards that came.
            if (all && context.exploredByTouch()) column.getChildAt(CARDS_SHOWN)?.requestFocus()
        }
        val more = cards.size - CARDS_SHOWN
        view.findViewById<TextView>(R.id.editor_links_more).run {
            isVisible = more > 0
            text =
                if (all) context.getString(R.string.link_less)
                else context.getString(R.string.link_more, more)
            contentDescription = "$text ${context.getString(R.string.link_card)}"
        }
        view.findViewById<View>(R.id.editor_links_remove).isVisible = more > 0 && screen.editable
    }

    private fun View.show(on: Boolean, fade: Boolean) {
        if (!fade || on == isVisible) {
            isVisible = on
            return
        }
        isVisible = true
        ObjectAnimator.ofFloat(this, View.ALPHA, alpha, if (on) 1f else 0f).run {
            duration = 250
            doOnEnd { isVisible = on }
            start()
        }
    }

    private var View.motion
        get() = getTag(R.id.editor_links) as? ValueAnimator
        set(value) = setTag(R.id.editor_links, value)

    /** Takes the list from the height it has to [to]. [then] runs when it is there. */
    private fun LinearLayout.stretch(to: Int, then: () -> Unit) {
        if (tag == to) return
        tag = to
        motion?.cancel()
        val from = height
        updateLayoutParams { height = from }
        motion =
            ValueAnimator.ofInt(from, to).apply {
                duration = 300
                interpolator = FastOutSlowInInterpolator()
                addUpdateListener { updateLayoutParams { height = it.animatedValue as Int } }
                doOnEnd { then() }
                start()
            }
    }

    private fun bind(card: View, link: LinkCard) {
        val context = card.context
        val title = link.title ?: link.url
        card.tag = link.url
        card.contentDescription = "${context.getString(R.string.link_card)}: $title; ${link.url}"
        card.setOnClickListener { context.follow(link.url) }
        card.setOnTouchListener(LinkSwipe(card, link.url))
        card.findViewById<TextView>(R.id.editor_link_title).run {
            keepType(14f, 500)
            text = title
        }
        card.findViewById<TextView>(R.id.editor_link_site).text = link.site
        val blank = ColorDrawable(blankPicture(screen.look.dark))
        card.findViewById<ImageView>(R.id.editor_link_image).run {
            if (tag == link) return@run
            tag = link
            Glide.with(context.applicationContext)
                .asBitmap()
                .load(link.image)
                .placeholder(blank)
                .error(blank)
                .transition(BitmapTransitionOptions.withCrossFade())
                .into(this)
        }
        card.findViewById<View>(R.id.editor_link_menu).run {
            isInvisible = !screen.editable
            setOnClickListener { offer(it, link.url) }
        }
    }

    private fun offer(button: View, url: String) {
        val context = button.context
        PopupMenu(context, button, Gravity.END or Gravity.TOP).run {
            menu.add(R.string.link_remove).setOnMenuItemClickListener {
                remove(listOf(url))
                true
            }
            menu.add(Menu.NONE, Menu.NONE, 1, R.string.copy_url).setOnMenuItemClickListener {
                val name = context.getString(R.string.link_url)
                context
                    .getSystemService(ClipboardManager::class.java)
                    .setPrimaryClip(ClipData.newPlainText(name, url))
                screen.say(R.string.link_copied)
                true
            }
            show()
        }
    }

    private fun remove(urls: List<String>) {
        screen.links.hide(urls)
        val text =
            if (urls.size == 1) screen.look.getString(R.string.link_removed)
            else screen.look.getString(R.string.links_removed, urls.size)
        screen.say(text, screen.look.getString(R.string.ed_undo)) {
            screen.links.hide(urls, on = false)
        }
    }

    private inner class LinkSwipe(private val card: View, private val url: String) :
        Swipe(card, VelocityTracker.obtain()) {
        override fun touched() = screen.editable

        override fun left() {
            // Out of sight until the list is without it.
            card.isInvisible = true
            remove(listOf(url))
        }
    }

    private companion object {
        /** A card and the space around it. */
        const val CARD_DP = 84f
    }
}

/** Opens [url] in the app for it, if there is one. */
internal fun Context.follow(url: String) =
    try {
        startActivity(Intent(Intent.ACTION_VIEW, url.toUri()))
        true
    } catch (_: ActivityNotFoundException) {
        false
    }

/** Asks what to do with a link that was touched while the text around it can be changed. */
internal fun BoardContext.askAboutLink(text: String, url: String): AlertDialog {
    val calls = Patterns.PHONE.matcher(text).matches()
    val open = getString(if (calls) R.string.link_call else R.string.link_open)
    val list = LayoutInflater.from(this).inflate(R.layout.dialog_list, null) as ListView
    list.adapter =
        ArrayAdapter(this, R.layout.dialog_row, listOf(open, getString(R.string.link_edit)))
    val dialog = MaterialAlertDialogBuilder(this).setTitle(text).setView(list).create()
    list.setOnItemClickListener { _, _, position, _ ->
        dialog.dismiss()
        if (position == 0) follow(url)
    }
    dialog.show()
    dialog.dress()
    return dialog
}
