package com.romeflix.tv.ui.phone.search

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.common.EmptyState
import com.romeflix.tv.ui.common.ErrorState
import com.romeflix.tv.ui.common.LoadingState
import com.romeflix.tv.ui.common.MediaCard
import com.romeflix.tv.ui.phone.support.RfxTopBar
import com.romeflix.tv.ui.phone.support.rfxTextFieldColors
import com.romeflix.tv.ui.phone.support.viewModelFactory

@Composable
fun SearchScreen(
    container: AppContainer,
    onOpenItem: (String) -> Unit,
    onBack: () -> Unit,
) {
    val vm: SearchViewModel = viewModel(factory = viewModelFactory { SearchViewModel(container) })
    val query by vm.query.collectAsState()
    val state by vm.state.collectAsState()

    Column(modifier = Modifier.fillMaxSize()) {
        RfxTopBar(title = "Buscar", onBack = onBack)
        OutlinedTextField(
            value = query,
            onValueChange = vm::onQueryChange,
            singleLine = true,
            label = { Text("Buscar películas, series…") },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp),
            colors = rfxTextFieldColors(),
        )

        when (val s = state) {
            is SearchUiState.Idle -> EmptyState(
                title = "Busca en tu biblioteca",
                message = "Escribe al menos dos letras para empezar.",
                glyph = "🔍",
            )
            is SearchUiState.Loading -> LoadingState(Modifier.fillMaxSize())
            is SearchUiState.Error -> ErrorState(s.message)
            is SearchUiState.Results -> {
                if (s.items.isEmpty()) {
                    EmptyState(
                        title = "Sin resultados",
                        message = "No hay nada para \"${s.query}\".",
                        glyph = "🤔",
                    )
                } else {
                    LazyVerticalGrid(
                        columns = GridCells.Adaptive(minSize = 120.dp),
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        items(items = s.items, key = { it.id }) { card ->
                            MediaCard(
                                card = card,
                                posterUrl = vm.posterUrl(s.baseUrl, card),
                                cardWidth = 120.dp,
                                onClick = { onOpenItem(card.id) },
                            )
                        }
                    }
                }
            }
        }
    }
}
