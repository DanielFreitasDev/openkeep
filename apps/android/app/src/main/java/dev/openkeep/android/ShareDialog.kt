package dev.openkeep.android

import android.app.Dialog
import android.content.Context
import android.content.DialogInterface
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Bundle
import android.text.InputFilter
import android.util.AttributeSet
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.ViewStub
import android.view.accessibility.AccessibilityEvent
import android.view.animation.Animation
import android.view.animation.Transformation
import android.widget.CheckBox
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentDialog
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.widget.AppCompatImageView
import androidx.core.net.toUri
import androidx.core.view.isInvisible
import androidx.core.view.isVisible
import androidx.fragment.app.DialogFragment
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.transition.Fade
import androidx.transition.TransitionManager
import com.bumptech.glide.Glide
import com.bumptech.glide.load.resource.bitmap.BitmapTransitionOptions
import com.bumptech.glide.load.resource.bitmap.DownsampleStrategy
import com.google.android.material.chip.Chip
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** The longest side with which the picture of a page is read. */
private const val PAGE_PICTURE_MAX = 4096

/**
 * What another app shares, to look at and complete before it becomes a note. It is the dialog of
 * the reference, page by page: the form with the accounts at its foot, and the labels.
 */
class ShareDialog : DialogFragment() {
    private val sharing
        get() = (requireActivity() as ShareActivity).sharing

    private lateinit var content: Shared
    private lateinit var account: Account
    private var labels = emptyList<JSONObject>()
    private var reading: Job? = null

    /** The ids of the labels for the note, and of those with a check on the page of labels. */
    private var chosen = emptySet<String>()
    private var checked = emptySet<String>()

    private lateinit var root: ViewGroup
    private lateinit var titleField: EditText
    private lateinit var textField: EditText
    private lateinit var tags: SharedLabels
    private lateinit var accountList: RecyclerView
    private lateinit var labelList: RecyclerView

    private val back =
        object : OnBackPressedCallback(false) {
            override fun handleOnBackPressed() = turn(toLabels = false)
        }

    override fun onCreateDialog(savedInstanceState: Bundle?): Dialog {
        val builder = MaterialAlertDialogBuilder(requireContext())
        root = LayoutInflater.from(builder.context).inflate(R.layout.share, null) as ViewGroup
        val state = savedInstanceState ?: Bundle.EMPTY
        content = sharing.content
        account = sharing.accounts.find { it.key == state.getString(ACCOUNT) } ?: sharing.usual()
        chosen = state.getStringArray(CHOSEN).orEmpty().toSet()
        checked = state.getStringArray(CHECKED).orEmpty().toSet()
        back.isEnabled = state.getBoolean(LABELLING)
        root.view<View>(R.id.share_form).isVisible = !back.isEnabled
        root.view<View>(R.id.share_labels).isVisible = back.isEnabled

        showContent()
        showAccounts()
        showLabels()
        root.view<TextView>(R.id.share_save).apply {
            keepType(14f, 500)
            setOnClickListener {
                val note =
                    newNote()
                        .put("title", "${titleField.text}")
                        .put("bodyHtml", "${textField.text}".fitting().plainBody())
                        .put("labelIds", JSONArray(chosen))
                sharing.save(content, account, note)
                dismiss()
            }
        }
        return builder.setView(root).create().also {
            (it as ComponentDialog).onBackPressedDispatcher.addCallback(this, back)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(ACCOUNT, account.key)
        outState.putStringArray(CHOSEN, chosen.toTypedArray())
        outState.putStringArray(CHECKED, checked.toTypedArray())
        outState.putBoolean(LABELLING, back.isEnabled)
    }

    override fun onDismiss(dialog: DialogInterface) {
        super.onDismiss(dialog)
        (activity as? ShareActivity)?.onClosed(this)
    }

    private fun showContent() {
        titleField =
            root.findViewById(if (content.host == null) R.id.share_title else R.id.share_page_title)
        titleField.setText(content.title)
        titleField.filters += InputFilter.LengthFilter(TITLE_MAX)
        titleField.keepType(18f, display = true, style = Typeface.BOLD)
        titleField.setOnClickListener { fold(account) }
        textField = root.findViewById(R.id.share_text)
        textField.setText(content.text)
        textField.filters += InputFilter.LengthFilter(BODY_MAX)
        textField.keepType(16f)
        textField.setOnClickListener { fold(account) }
        if (content.host == null) titleField.isVisible = true
        else {
            val page: View = root.findViewById(R.id.share_page)
            page.isVisible = true
            page.setOnClickListener { fold(account) }
            root.view<TextView>(R.id.share_page_host).text = content.host
            // Drawn from all of its pixels it looks sharper than a reduced copy.
            if (content.page != null)
                Glide.with(this)
                    .load(content.page)
                    .override(PAGE_PICTURE_MAX)
                    .downsample(DownsampleStrategy.CENTER_INSIDE)
                    .dontTransform()
                    .into(root.view(R.id.share_page_picture))
        }
        root.view<SharedPictures>(R.id.share_pictures).show(content.pictures, content.ratios)
        content.reminder?.let { reminder ->
            val chip = root.view<ViewStub>(R.id.share_reminder).inflate() as Chip
            val colors = ChipColors(chip.context, "default", "none", requireContext().isDark)
            Due(chip.context, reminder).show(chip, colors.fill, colors.ink)
        }
    }

    // The accounts, of which the one that gets the note is always to be seen at the foot.

    private fun showAccounts() {
        val accounts = sharing.accounts
        accountList = root.findViewById(R.id.share_account_list)
        root.view<View>(R.id.share_accounts).isVisible = accounts.size > 1
        if (accounts.size == 1) return
        accountList.layoutManager = LinearLayoutManager(accountList.context)
        accountList.adapter = AccountRows()
        showAccount(root.findViewById(R.id.share_account), account)
        root.view<View>(R.id.share_mark).setOnClickListener { unfold() }
    }

    private fun showAccount(row: View, account: Account) {
        // The same address can have an account on more than one server.
        val alone = sharing.accounts.count { it.email == account.email } == 1
        val host = account.url.toUri().host
        row.view<TextView>(R.id.share_address).text =
            if (alone) account.email else "${account.email} · $host"
        row.view<TextView>(R.id.share_initial).apply {
            keepType(12f, 500)
            text = account.email.take(1).uppercase()
        }
    }

    /** Has the list of the accounts grow over the form, as far as it needs to. */
    private fun unfold() {
        accountList.scrollToPosition(0)
        accountList.adapter?.notifyDataSetChanged()
        val shield: View = root.findViewById(R.id.share_shield)
        shield.isVisible = true
        val box: View = root.findViewById(R.id.share_accounts)
        val row = resources.getDimension(R.dimen.share_account)
        val room = root.view<View>(R.id.share_form).height.toFloat()
        val count = sharing.accounts.size
        val height = if ((count + 1) * row < room) count * row else room
        box.startAnimation(
            Growth(box, height).apply {
                startOffset = 20
                duration = 220
            }
        )
        val current: View = root.findViewById(R.id.share_account)
        current.animate().alpha(0f).setStartDelay(120).setDuration(120).withEndAction {
            current.isInvisible = true
        }
        current.view<View>(R.id.share_mark).animate().rotation(180f).setStartDelay(20).duration =
            220
        accountList.alpha = 0f
        accountList
            .animate()
            .withStartAction { accountList.isVisible = true }
            .alpha(1f)
            .setStartDelay(100)
            .setDuration(120)
            .withEndAction {
                shield.isVisible = false
                accountList
                    .getChildAt(0)
                    ?.sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_FOCUSED)
            }
    }

    /** Leaves only [next] of the list of the accounts, which moves there from [top] in the list. */
    private fun fold(next: Account, top: Float = 0f) {
        if (!accountList.isVisible) return
        val current: View = root.findViewById(R.id.share_account)
        if (next != account) {
            account = next
            chosen = emptySet()
            checked = emptySet()
            showLabels()
            showAccount(current, next)
        }
        val shield: View = root.findViewById(R.id.share_shield)
        shield.isVisible = true
        accountList.animate().alpha(0f).setStartDelay(120).setDuration(120).withEndAction {
            accountList.isVisible = false
        }
        current.isVisible = true
        current.y = top
        current.animate().alpha(1f).y(0f).setStartDelay(120).duration = 200
        current.view<View>(R.id.share_mark).animate().rotation(0f).setStartDelay(120).duration = 200
        val box: View = root.findViewById(R.id.share_accounts)
        box.startAnimation(
            Growth(box, resources.getDimension(R.dimen.share_account)) { shield.isVisible = false }
                .apply {
                    startOffset = 120
                    duration = 200
                }
        )
    }

    /** Takes [view] from its height to the one [until] which it grows or shrinks. */
    private class Growth(
        private val view: View,
        private val until: Float,
        private val done: () -> Unit = {},
    ) : Animation(), Animation.AnimationListener {
        private val from = view.height

        init {
            setAnimationListener(this)
        }

        override fun applyTransformation(progress: Float, transformation: Transformation) {
            view.layoutParams.height = (from + (until - from) * progress).toInt()
            view.requestLayout()
        }

        override fun onAnimationStart(animation: Animation) = Unit

        override fun onAnimationRepeat(animation: Animation) = Unit

        override fun onAnimationEnd(animation: Animation) = done()
    }

    private inner class AccountRows : RecyclerView.Adapter<Holder>() {
        /** The one that has the note so far comes first. */
        private val accounts
            get() = sharing.accounts.sortedBy { it != account }

        override fun getItemCount() = sharing.accounts.size

        override fun onCreateViewHolder(parent: ViewGroup, type: Int) =
            Holder(parent, R.layout.share_account)

        override fun onBindViewHolder(holder: Holder, position: Int) {
            val row = holder.itemView
            val shown = accounts[position]
            showAccount(row, shown)
            row.view<ImageView>(R.id.share_mark).apply {
                isInvisible = shown != account
                setImageResource(R.drawable.board_done)
            }
            row.setOnClickListener { fold(shown, row.y) }
        }
    }

    // The labels, which the form only offers when there are any.

    private fun showLabels() {
        val offer: View = root.findViewById(R.id.share_tags)
        tags = root.findViewById(R.id.share_chosen)
        labelList = root.findViewById(R.id.share_label_list)
        if (labelList.adapter == null) {
            labelList.layoutManager = LinearLayoutManager(labelList.context)
            labelList.adapter = LabelRows()
            root.view<View>(R.id.share_tag).setOnClickListener { turn(toLabels = true) }
            tags.setOnClickListener { turn(toLabels = true) }
            root.view<TextView>(R.id.share_labels_title).keepType(22f, display = true)
            root.view<TextView>(R.id.share_labels_done).apply {
                keepType(14f, 500)
                setOnClickListener {
                    chosen = checked
                    turn(toLabels = false)
                }
            }
        }
        offer.isInvisible = true
        val from = account
        reading?.cancel()
        reading =
            lifecycleScope.launch {
                labels =
                    withContext(Dispatchers.IO) {
                        from.db.labels().arranged(byHand = from.setting("openkeepExtras"))
                    }
                offer.isInvisible = labels.isEmpty()
                showChosen()
            }
    }

    private fun showChosen() {
        tags.show(labels.filter { it.id in chosen }.map { it.name })
        labelList.adapter?.notifyDataSetChanged()
    }

    /** Puts one page in the place of the other. */
    private fun turn(toLabels: Boolean) {
        // Whatever was checked and not confirmed is forgotten.
        checked = chosen
        showChosen()
        TransitionManager.beginDelayedTransition(root, Fade(Fade.IN).setDuration(300))
        root.view<View>(R.id.share_form).isVisible = !toLabels
        root.view<View>(R.id.share_labels).isVisible = toLabels
        back.isEnabled = toLabels
    }

    private inner class LabelRows : RecyclerView.Adapter<Holder>() {
        override fun getItemCount() = labels.size

        override fun onCreateViewHolder(parent: ViewGroup, type: Int) =
            Holder(parent, R.layout.labels_pick).apply {
                itemView.view<View>(R.id.labels_plus).isVisible = false
                itemView.view<View>(R.id.labels_some).isVisible = false
                itemView.view<TextView>(R.id.labels_name).keepType(16f)
            }

        override fun onBindViewHolder(holder: Holder, position: Int) {
            val label = labels[position]
            holder.itemView.view<TextView>(R.id.labels_name).text = label.name
            val box: CheckBox = holder.itemView.findViewById(R.id.labels_check)
            box.setOnCheckedChangeListener(null)
            box.isChecked = label.id in checked
            box.contentDescription = label.name
            box.setOnCheckedChangeListener { _, on ->
                checked = if (on) checked + label.id else checked - label.id
            }
            holder.itemView.view<View>(R.id.labels_touch).setOnClickListener { box.toggle() }
        }
    }

    private class Holder(parent: ViewGroup, layout: Int) :
        RecyclerView.ViewHolder(LayoutInflater.from(parent.context).inflate(layout, parent, false))

    private companion object {
        const val ACCOUNT = "account"
        const val CHOSEN = "chosen"
        const val CHECKED = "checked"
        const val LABELLING = "labelling"
    }
}

private fun <T : View> View.view(id: Int): T = findViewById(id)

/**
 * The pictures that come along: up to three side by side, as high as their shapes let them be
 * together. The last one tells how many more there are.
 */
internal class SharedPictures(context: Context, attrs: AttributeSet) : ViewGroup(context, attrs) {
    private val gap = context.pixels(4f)
    private var ratios = emptyList<Double>()

    /** Shows [pictures], the first of which have these [ratios] of width to height. */
    fun show(pictures: List<Uri>, ratios: List<Double>) {
        removeAllViews()
        this.ratios = ratios
        for (uri in pictures.take(ratios.size)) {
            val view = AppCompatImageView(context)
            view.scaleType = ImageView.ScaleType.CENTER_CROP
            view.setImageDrawable(ColorDrawable(blankPicture(context.isDark)))
            addView(view)
            Glide.with(context.applicationContext)
                .asBitmap()
                .load(uri)
                .centerCrop()
                .transition(BitmapTransitionOptions.withCrossFade())
                .into(view)
        }
        val hidden = pictures.size - ratios.size
        if (hidden == 0) return
        val rest = TextView(context)
        rest.keepType(16f)
        rest.gravity = Gravity.CENTER
        rest.setTextColor(0xffffffff.toInt())
        rest.setBackgroundColor(0x89000000.toInt())
        rest.text = context.getString(R.string.share_more, hidden + 1)
        addView(rest)
    }

    private fun heightFor(width: Int) =
        if (ratios.isEmpty()) 0 else ((width - (ratios.size - 1) * gap) / ratios.sum()).toInt()

    /** Hands [place] each view with the sides that it has at this [width]. */
    private inline fun arrange(width: Int, place: (View, Int, Int) -> Unit) {
        val height = heightFor(width)
        var left = 0
        for (index in 0 until childCount) {
            // What tells of the others lies over the last picture.
            val last = index >= ratios.lastIndex
            val right = if (last) width else left + (height * ratios[index]).toInt()
            place(getChildAt(index), left, right)
            if (!last) left = right + gap
        }
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val height = heightFor(width)
        arrange(width) { view, left, right ->
            view.measure(
                MeasureSpec.makeMeasureSpec(right - left, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
            )
        }
        setMeasuredDimension(width, height)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        arrange(width) { view, start, end -> view.layout(start, 0, end, height) }
    }
}

/** The names of the labels for the note, as many as there is room for, and how many more. */
internal class SharedLabels(context: Context, attrs: AttributeSet) : LinearLayout(context, attrs) {
    private var names = emptyList<String>()
    private var room = 0

    fun show(names: List<String>) {
        this.names = names
        room = 0
        requestLayout()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        if (width != room) fill(width)
        room = width
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    private fun fill(width: Int) {
        removeAllViews()
        var used = 0
        names.forEachIndexed { index, name ->
            val tag = tag(name)
            val rest = names.size - index
            used += tag.measuredWidth
            val more = if (rest == 1) 0 else tag(more(rest - 1)).measuredWidth
            if (used + more > width) return addView(tag(more(rest)))
            addView(tag)
        }
    }

    private fun more(count: Int) = context.getString(R.string.share_more, count)

    private fun tag(name: String): View {
        val tag = LayoutInflater.from(context).inflate(R.layout.share_tag, this, false)
        tag.view<TextView>(R.id.share_tag_name).text = name
        tag.measure(0, 0)
        return tag
    }
}
