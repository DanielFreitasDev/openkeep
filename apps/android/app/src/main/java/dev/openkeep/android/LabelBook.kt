package dev.openkeep.android

import androidx.annotation.StringRes
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.text.Collator
import org.json.JSONObject

/** As many labels as the server lets an account have. */
internal const val LABELS_MAX = 50

/** As many letters as Keep lets a label's name have. */
internal const val LABEL_NAME_MAX = 50

/**
 * The account's labels as the screens know them. What is done to one is kept on the device at once
 * and reaches the server with the next sync, so nothing here waits for the network.
 */
internal class LabelBook(
    private val account: Account,
    known: MutableState<List<JSONObject>> = mutableStateOf(emptyList()),
    private val changed: () -> Unit,
) {
    var labels by known
        private set

    fun show(labels: List<JSONObject>) {
        // The web app offers an order of one's own, and does so along with its other extras.
        this.labels = labels.arranged(byHand = account.setting("openkeepExtras"))
    }

    fun create(name: String): JSONObject {
        val label = account.db.createLabel(name)
        show(labels + label)
        changed()
        return label
    }

    fun rename(id: String, name: String) {
        account.db.renameLabel(id, name)
        show(labels.map { if (it.id == id) JSONObject(it.toString()).put("name", name) else it })
        changed()
    }

    /** Deletes a label with the ones inside it, and returns the ids of them all. */
    fun delete(id: String): Set<String> {
        account.db.deleteLabel(id)
        val gone = labels.within(id)
        show(labels.filterNot { it.id in gone })
        changed()
        return gone
    }
}

internal val JSONObject.name: String
    get() = optString("name")

/** The label this one is inside of, which only the web app can arrange. */
private val JSONObject.parent: String?
    get() = if (isNull("parentId")) null else getString("parentId")

/**
 * The order in which labels are listed: by name as in Keep, or else the way they were arranged
 * [byHand]. Labels inside another follow it.
 */
internal fun List<JSONObject>.arranged(byHand: Boolean): List<JSONObject> {
    val collator = Collator.getInstance()
    val byName =
        Comparator<JSONObject> { a, b -> collator.compare(a.name.uppercase(), b.name.uppercase()) }
    // A label the server has not placed yet will come last.
    val order =
        if (byHand)
            compareBy<JSONObject>({ !it.has("position") }, { it.optString("position") })
                .then(byName)
        else byName
    val ids = mapTo(HashSet()) { it.id }
    val groups = groupBy { label -> label.parent?.takeIf { it in ids } }
    fun list(parent: String?): List<JSONObject> =
        groups[parent].orEmpty().sortedWith(order).flatMap { listOf(it) + list(it.id) }
    return list(null)
}

/** [id] and the ids of the labels inside it, however deep. */
internal fun List<JSONObject>.within(id: String): Set<String> {
    val ids = mutableSetOf(id)
    while (any { it.parent in ids && ids.add(it.id) }) Unit
    return ids
}

/** What is wrong with [name] for the label [id], or for a new one. Null when nothing is. */
@StringRes
internal fun List<JSONObject>.objection(name: String, id: String? = null): Int? {
    val parent = find { it.id == id }?.parent
    return when {
        name.isBlank() -> R.string.label_blank
        name.length > LABEL_NAME_MAX -> R.string.label_long
        '/' in name -> R.string.label_slash
        any { it.id != id && it.parent == parent && it.name.equals(name, ignoreCase = true) } ->
            R.string.label_exists
        else -> null
    }
}
