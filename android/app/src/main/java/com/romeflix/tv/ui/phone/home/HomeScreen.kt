package com.romeflix.tv.ui.phone.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.romeflix.tv.core.Card
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.common.EmptyState
import com.romeflix.tv.ui.common.ErrorState
import com.romeflix.tv.ui.common.HeroBanner
import com.romeflix.tv.ui.common.LoadingState
import com.romeflix.tv.ui.common.MediaRow
import com.romeflix.tv.ui.phone.support.RfxIconButton
import com.romeflix.tv.ui.phone.support.RfxTopBar
import com.romeflix.tv.ui.phone.support.viewModelFactory

@Composable
fun HomeScreen(
    container: AppContainer,
    onOpenItem: (String) -> Unit,
    onOpenSearch: () -> Unit,
    onOpenSettings: () -> Unit,
    onSwitchProfile: () -> Unit,
) {
    val vm: HomeViewModel = viewModel(factory = viewModelFactory { HomeViewModel(container) })
    val state by vm.state.collectAsState()

    Column(modifier = Modifier.fillMaxSize()) {
        RfxTopBar(
            title = "RomeFlix",
            actions = {
                RfxIconButton(glyph = "🔍", contentDescription = "Buscar", onClick = onOpenSearch)
                RfxIconButton(glyph = "👤", contentDescription = "Cambiar perfil", onClick = onSwitchProfile)
                RfxIconButton(glyph = "⚙", contentDescription = "Ajustes", onClick = onOpenSettings)
            },
        )

        when (val s = state) {
            is HomeUiState.Loading -> LoadingState(Modifier.fillMaxSize(), "Cargando tu biblioteca…")
            is HomeUiState.NoServer -> EmptyState(
                title = "Sin servidor",
                message = "Conéctate a un servidor RomeFlix para ver tu biblioteca.",
                glyph = "📡",
                actionLabel = "Elegir servidor",
                onAction = onSwitchProfile,
            )
            is HomeUiState.Error -> ErrorState(s.message, onRetry = vm::refresh)
            is HomeUiState.Ready -> HomeContent(
                state = s,
                posterUrl = { card -> vm.posterUrl(s.baseUrl, card) },
                backdropUrl = { id -> vm.backdropUrl(s.baseUrl, id) },
                onOpenItem = onOpenItem,
            )
        }
    }
}

@Composable
private fun HomeContent(
    state: HomeUiState.Ready,
    posterUrl: (Card) -> String,
    backdropUrl: (String) -> String,
    onOpenItem: (String) -> Unit,
) {
    if (state.rows.isEmpty()) {
        EmptyState(
            title = "Biblioteca vacía",
            message = "Aún no hay nada en ${state.serverName}. Conecta un disco USB y escanea desde Ajustes.",
            glyph = "🎬",
        )
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        state.hero?.let { hero ->
            item(key = "hero") {
                HeroBanner(
                    card = hero,
                    backdropUrl = backdropUrl(hero.id),
                    primaryLabel = "Más información",
                    onPrimary = { onOpenItem(hero.id) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(280.dp),
                )
            }
        }

        items(items = state.rows, key = { it.key }) { row ->
            MediaRow(
                title = row.title,
                items = row.items,
                posterUrl = { card -> posterUrl(card) },
                onItemClick = { card -> onOpenItem(card.id) },
                modifier = Modifier.padding(top = 8.dp),
            )
        }
    }
}
