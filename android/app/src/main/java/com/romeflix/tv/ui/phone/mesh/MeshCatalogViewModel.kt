package com.romeflix.tv.ui.phone.mesh

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.romeflix.tv.core.Card
import com.romeflix.tv.di.AppContainer
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

sealed interface MeshCatalogUiState {
    data object Loading : MeshCatalogUiState
    data object Empty : MeshCatalogUiState
    data class Items(val items: List<Card>) : MeshCatalogUiState
}

/**
 * Browses the aggregated catalog of the P2P-direct nodes the user has added.
 * The catalog is served from [MeshRepository.catalog], which returns each node's
 * already-verified, cached items (no network on this path). Selecting an item
 * plays it via the mesh:<node8>:<shareId> id, which the player resolves to a
 * jlibtorrent-backed local stream.
 */
class MeshCatalogViewModel(container: AppContainer) : ViewModel() {

    val state: StateFlow<MeshCatalogUiState> =
        container.meshRepository.catalog()
            .map { items ->
                if (items.isEmpty()) MeshCatalogUiState.Empty
                else MeshCatalogUiState.Items(items)
            }
            .catch { emit(MeshCatalogUiState.Empty) }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), MeshCatalogUiState.Loading)
}
