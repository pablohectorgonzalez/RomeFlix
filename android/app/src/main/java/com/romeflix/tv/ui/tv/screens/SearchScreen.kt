@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.tv.foundation.ExperimentalTvFoundationApi
import androidx.tv.foundation.lazy.grid.TvGridCells
import androidx.tv.foundation.lazy.grid.TvLazyVerticalGrid
import androidx.tv.foundation.lazy.grid.items
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.components.RequestInitialFocus
import com.romeflix.tv.ui.tv.components.TvLoadingIndicator
import com.romeflix.tv.ui.tv.components.TvMediaCard
import com.romeflix.tv.ui.tv.components.TvTextField
import com.romeflix.tv.ui.tv.model.TvCardItem
import com.romeflix.tv.ui.tv.model.rawId
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.tvViewModel

@Composable
fun SearchRoute(onOpenItem: (String) -> Unit) {
    val vm = tvViewModel { deps: TvDependencies -> SearchViewModel(deps) }
    val state by vm.state.collectAsState()
    SearchScreen(
        state = state,
        onQueryChange = vm::onQueryChange,
        onOpenItem = { onOpenItem(it.rawId) },
    )
}

@Composable
fun SearchScreen(
    state: SearchViewModel.UiState,
    onQueryChange: (String) -> Unit,
    onOpenItem: (TvCardItem) -> Unit,
) {
    val fieldFocus = remember { FocusRequester() }
    Column(
        modifier = Modifier.fillMaxSize().background(RomeFlixTvColors.Background).padding(48.dp),
    ) {
        Text(
            "Buscar",
            style = MaterialTheme.typography.headlineMedium,
            color = RomeFlixTvColors.OnBackground,
        )
        Spacer(Modifier.height(16.dp))
        TvTextField(
            value = state.query,
            onValueChange = onQueryChange,
            placeholder = "Películas, series, familiares…",
            focusRequester = fieldFocus,
            imeAction = ImeAction.Search,
        )
        Spacer(Modifier.height(24.dp))

        Box(Modifier.fillMaxSize()) {
            when {
                state.loading && state.results.isEmpty() ->
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { TvLoadingIndicator() }

                state.error != null ->
                    CenteredHint(state.error)

                state.query.isBlank() ->
                    CenteredHint("Escribe para buscar en tu biblioteca.")

                state.searched && state.results.isEmpty() ->
                    CenteredHint("Sin resultados para «${state.query}».")

                else -> ResultsGrid(state.results, onOpenItem)
            }
        }
    }

    RequestInitialFocus(fieldFocus)
}

@Composable
private fun ResultsGrid(results: List<TvCardItem>, onOpenItem: (TvCardItem) -> Unit) {
    TvLazyVerticalGrid(
        columns = TvGridCells.Fixed(6),
        contentPadding = PaddingValues(bottom = 32.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        items(items = results, key = { it.id }) { item ->
            TvMediaCard(item = item, onClick = { onOpenItem(item) })
        }
    }
}

@Composable
private fun CenteredHint(text: String) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text(text, style = MaterialTheme.typography.titleMedium, color = RomeFlixTvColors.Muted)
    }
}
