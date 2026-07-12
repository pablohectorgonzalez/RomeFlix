package com.romeflix.tv.ui.tv.navigation

import android.net.Uri

/**
 * Navigation routes for the TV app. Item ids can contain ':' (mesh ids,
 * `show:` cards) so they are URL-encoded into a single path argument.
 */
object TvDestinations {
    const val SERVERS = "servers"
    const val PROFILES = "profiles"
    const val HOME = "home"
    const val SEARCH = "search"
    const val SETTINGS = "settings"

    const val ARG_ITEM_ID = "itemId"
    const val ARG_START = "start"

    const val DETAIL_ROUTE = "detail/{$ARG_ITEM_ID}"
    const val PLAYER_ROUTE = "player/{$ARG_ITEM_ID}?$ARG_START={$ARG_START}"

    fun detail(itemId: String): String = "detail/${Uri.encode(itemId)}"

    fun player(itemId: String, startSeconds: Double = 0.0): String =
        "player/${Uri.encode(itemId)}?$ARG_START=$startSeconds"
}
