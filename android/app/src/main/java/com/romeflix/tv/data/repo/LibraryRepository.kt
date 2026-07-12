package com.romeflix.tv.data.repo

import com.romeflix.tv.core.Card
import com.romeflix.tv.core.Row
import com.romeflix.tv.data.prefs.PreferencesStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first

/**
 * Unifies the two library sources into one reactive Home feed:
 *
 *  - the RomeFlix **server** for the active selection (its rows, including any
 *    "Compartido en la red" row the Pi proxies from its mesh companion), and
 *  - the on-device **P2P-direct** engine ([MeshRepository]) — items pulled
 *    straight from the swarm, available even when the Pi is off.
 *
 * The active server/profile and the direct catalog are all read from cold
 * sources, so [home] re-emits when any of them change or [refresh] is called.
 * When the server is unreachable but direct nodes have items, the feed degrades
 * to just the P2P-direct row instead of failing — the point of the direct path.
 */
class LibraryRepository(
    private val serverRepository: ServerRepository,
    private val meshRepository: MeshRepository,
    private val preferences: PreferencesStore
) {

    private val refreshTrigger = MutableStateFlow(0L)

    /** Force a re-fetch of the server rows (pull-to-refresh, after a scan, …). */
    fun refresh() {
        refreshTrigger.value = System.nanoTime()
    }

    /** Unified Home rows for the active server/profile plus P2P-direct items. */
    fun home(): Flow<Result<List<Row>>> =
        combine(
            preferences.activeServer,
            preferences.activeProfileId,
            meshRepository.catalog(),
            refreshTrigger
        ) { server, profileId, directCards, _ ->
            if (server == null) {
                Result.success(if (directCards.isEmpty()) emptyList() else listOf(directRow(directCards)))
            } else {
                serverRepository.library(server.apiBaseUrl, profileId).fold(
                    onSuccess = { library -> Result.success(mergeRows(library.rows, directCards)) },
                    onFailure = { error ->
                        if (directCards.isNotEmpty()) Result.success(listOf(directRow(directCards)))
                        else Result.failure(error)
                    }
                )
            }
        }

    /** One-shot hybrid rows for the active selection (e.g. a manual refresh). */
    suspend fun homeOnce(): Result<List<Row>> = home().first()

    private fun mergeRows(serverRows: List<Row>, directCards: List<Card>): List<Row> {
        if (directCards.isEmpty()) return serverRows

        // Do not duplicate ids the Pi's own mesh row already shows.
        val alreadyShown = serverRows
            .firstOrNull { it.key == SERVER_MESH_KEY }
            ?.items?.mapTo(HashSet()) { it.id }
            ?: emptySet<String>()
        val unique = directCards.filterNot { it.id in alreadyShown }
        if (unique.isEmpty()) return serverRows

        val direct = directRow(unique)
        // Slot the direct row just after "Seguir viendo" when present; else first.
        val continueIndex = serverRows.indexOfFirst { it.key == CONTINUE_KEY }
        return if (continueIndex >= 0) {
            serverRows.toMutableList().apply { add(continueIndex + 1, direct) }
        } else {
            buildList {
                add(direct)
                addAll(serverRows)
            }
        }
    }

    private fun directRow(cards: List<Card>): Row =
        Row(key = DIRECT_ROW_KEY, title = "En tus nodos P2P", items = cards)

    private companion object {
        const val CONTINUE_KEY = "continue"
        const val SERVER_MESH_KEY = "mesh"
        const val DIRECT_ROW_KEY = "p2p-direct"
    }
}
