package dev.openkeep.android

import android.content.Context
import androidx.core.content.edit
import java.time.LocalTime
import org.json.JSONObject

/**
 * The account's settings on the server (/api/settings) that this app goes by, and their defaults.
 */
private val accountSettings =
    mapOf(
        "addItemsToBottom" to true,
        "moveCheckedToBottom" to true,
        "richLinkPreviews" to true,
        "sharingEnabled" to true,
        "openkeepExtras" to false,
    )

/** The account's names for times of the day on the server, and what they mean at first. */
private val accountHours =
    mapOf(
        "reminderMorning" to "08:00",
        "reminderAfternoon" to "13:00",
        "reminderEvening" to "18:00",
    )

private val Account.memory
    get() = context.getSharedPreferences(key, Context.MODE_PRIVATE)

/** A setting as the device last saw or changed it. */
internal fun Account.setting(name: String): Boolean {
    // Up to 1.61 the accounts on a device shared one copy of these.
    val shared = Account.prefs(context).getBoolean("server_$name", accountSettings.getValue(name))
    return memory.getBoolean("setting-$name", shared)
}

/** The times that reminders offer as morning, afternoon and evening. */
internal fun Account.hours() =
    accountHours.map { (name, usual) ->
        LocalTime.parse(memory.getString("setting-$name", null) ?: usual)
    }

/** Changes a setting here. The next sync tells the server. */
internal fun Account.set(name: String, value: Boolean) =
    memory.edit {
        putBoolean("setting-$name", value)
        putBoolean("unsent-$name", true)
    }

private fun Account.unsent() =
    accountSettings.keys.filter { memory.getBoolean("unsent-$it", false) }

internal fun Account.pushSettings() {
    val sent = unsent().associateWith(::setting)
    if (sent.isEmpty()) return
    request("PATCH", "/api/settings", JSONObject(sent))
    memory.edit { for ((name, value) in sent) if (setting(name) == value) remove("unsent-$name") }
}

internal fun Account.pullSettings() {
    val fresh = JSONObject(request("GET", "/api/settings"))
    val names = accountSettings.keys.filter(fresh::has) - unsent().toSet()
    memory.edit {
        for (name in names) putBoolean("setting-$name", fresh.getBoolean(name))
        for (name in accountHours.keys.filter(fresh::has)) putString(
            "setting-$name",
            fresh.getString(name),
        )
    }
}

/** Learns how long the server keeps notes in the trash, which the warnings about it say. */
internal fun Account.pullTrashDays() {
    val days = JSONObject(request("GET", "/api/meta")).optInt("trashRetentionDays", 7)
    Account.prefs(context).edit { putInt("trash_retention_days", days) }
}
