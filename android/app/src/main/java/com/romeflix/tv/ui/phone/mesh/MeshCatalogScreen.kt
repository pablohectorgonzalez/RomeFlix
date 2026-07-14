package com.romeflix.tv.ui.phone.mesh

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.common.EmptyState
import com.romeflix.tv.ui.common.LoadingState
import com.romeflix.tv.ui.common.MediaCard
import com.romeflix.tv.ui.phone.support.RfxTopBar
import com.romeflix.tv.ui.phone.support.viewModelFactory

/**
 * P2P-direct catalog: the titles shared by the nodes the user added by invite
 * code. Tapping one starts jlibtorrent playback (no RomeFlix server involved).
 */
@Composable
fun MeshCatalogScreen(
    container: AppContainer,
    onPlay: (String) -> Unit,
    onBack: () -> Unit,
) {
    val vm: MeshCatalogViewModel = viewModel(factory = viewModelFactory { MeshCatalogViewModel(container) })
    val state by vm.state.collectAsState()

    Column(modifier = Modifier.fillMaxSize()) {
        RfxTopBar(title = "Contenido P2P", onBack = onBack)
        when (val s = state) {
            is MeshCatalogUiState.Loading -> LoadingState(Modifier.fillMaxSize())
            is MeshCatalogUiState.Empty -> EmptyState(
                title = "Aún no hay contenido compartido",
                message = "Añade el código RFX1- de un familiar para ver y reproducir lo que comparte.",
                glyph = "🔗",
            )
            is MeshCatalogUiState.Items -> LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 120.dp),
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                items(items = s.items, key = { it.id }) { card ->
                    MediaCard(
                        card = card,
                        posterUrl = null,
                        cardWidth = 120.dp,
                        onClick = { onPlay(card.id) },
                    )
                }
            }
        }
    }
}
