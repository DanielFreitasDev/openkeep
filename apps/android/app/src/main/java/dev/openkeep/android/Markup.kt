package dev.openkeep.android

import android.content.res.Resources
import android.graphics.Typeface
import android.text.Editable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextPaint
import android.text.style.AbsoluteSizeSpan
import android.text.style.MetricAffectingSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.util.TypedValue
import android.util.TypedValue.COMPLEX_UNIT_SP
import org.jsoup.Jsoup
import org.jsoup.nodes.Element
import org.jsoup.nodes.Node
import org.jsoup.nodes.TextNode
import org.jsoup.parser.Parser

/**
 * One mark of a note's markup, by its opening [tag]. One span each keeps them independent. Titles
 * within a text are larger and no heavier, as in Keep.
 */
internal class Mark(val tag: String) : MetricAffectingSpan() {
    val name = tag.substringBefore(' ')

    /** Where a link leads. */
    val url: String?
        get() =
            if (name == "a") Parser.unescapeEntities(tag.substringAfter('"').dropLast(1), true)
            else null

    private val style: MetricAffectingSpan? =
        when (name) {
            "strong" -> StyleSpan(Typeface.BOLD)
            "em" -> StyleSpan(Typeface.ITALIC)
            "code" -> TypefaceSpan("monospace")
            "h1" -> AbsoluteSizeSpan(headingSize(24f))
            in headings -> AbsoluteSizeSpan(headingSize(20f))
            else -> null
        }

    override fun updateMeasureState(paint: TextPaint) {
        style?.updateMeasureState(paint)
    }

    override fun updateDrawState(paint: TextPaint) {
        style?.updateDrawState(paint)
        when (name) {
            "u" -> paint.isUnderlineText = true
            "s" -> paint.isStrikeThruText = true
            "a" -> {
                paint.isUnderlineText = true
                paint.color = paint.linkColor
            }
        }
    }
}

private fun headingSize(sp: Float) =
    TypedValue.applyDimension(COMPLEX_UNIT_SP, sp, Resources.getSystem().displayMetrics).toInt()

internal val headings = (1..6).map { "h$it" }

/** Reads a body into text whose marks are the spans [style] gives for their tags. */
internal fun decodeBody(html: String, style: (String) -> Any? = ::Mark): SpannableStringBuilder {
    val out = SpannableStringBuilder()
    fun read(node: Node) {
        if (node is TextNode) {
            out.append(node.wholeText)
            return
        }
        if (node !is Element) return
        val name = node.normalName()
        if (name == "br") {
            out.append('\n')
            return
        }
        val tag = if (name == "a") linkTag(node.attr("href")) else name
        val start = out.length
        node.childNodes().forEach(::read)
        if (name != "p" && out.length > start)
            style(tag)?.let { out.setSpan(it, start, out.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
    }
    Jsoup.parseBodyFragment(html).body().childNodes().forEachIndexed { i, node ->
        if (i > 0 && node is Element && (node.tagName() == "p" || node.tagName() in headings))
            out.append('\n')
        read(node)
    }
    return out
}

internal fun linkTag(url: String) = "a href=\"${escape(url)}\""

private fun escape(s: String) =
    s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")

/** This plain text in the markup of a note's body. */
internal fun String.plainBody() = lineSequence().joinToString("") { "<p>${escape(it)}</p>" }

/** As much of this plain text as the body of a note can hold. */
internal fun String.fitting(): String {
    var words = cut(BODY_MAX)
    while (true) {
        val size = words.plainBody().length
        if (size <= BODY_MARKUP_MAX) return words
        words = words.cut((words.length.toLong() * BODY_MARKUP_MAX / size).toInt())
    }
}

/** The first [most] characters, or one less rather than half an emoji. */
internal fun String.cut(most: Int) =
    when {
        length <= most -> this
        getOrNull(most - 1)?.isHighSurrogate() == true -> take(most - 1)
        else -> take(most)
    }

// Encode adjacent runs with a common stack prefix. Crossing marks must close
// and reopen at the boundary to remain valid when TipTap parses them again.
internal fun encodeBody(text: Editable) = buildString {
    var start = 0
    val raw = text.toString()
    while (start <= raw.length) {
        val end = raw.indexOf('\n', start).takeIf { it >= 0 } ?: raw.length
        val block =
            text.getSpans(start, end, Mark::class.java).firstOrNull { it.tag in headings }?.tag
                ?: "p"
        append("<$block>")
        var active = emptyList<String>()
        fun switch(next: List<String>) {
            val prefix = active.zip(next).takeWhile { it.first == it.second }.size
            active.drop(prefix).asReversed().forEach { append("</${it.substringBefore(' ')}>") }
            next.drop(prefix).forEach { append("<$it>") }
            active = next
        }
        var pos = start
        while (pos < end) {
            val next = text.nextSpanTransition(pos, end, Mark::class.java)
            switch(
                text
                    .getSpans(pos, next, Mark::class.java)
                    .map { it.tag }
                    .filterNot { it in headings }
                    .distinct()
                    .sorted()
            )
            append(escape(raw.substring(pos, next)))
            pos = next
        }
        switch(emptyList())
        append("</$block>")
        start = end + 1
    }
}
