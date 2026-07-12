@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.unit.dp
import androidx.tv.foundation.ExperimentalTvFoundationApi
import androidx.tv.foundation.lazy.list.TvLazyColumn
import androidx.tv.foundation.lazy.list.itemsIndexed
import androidx.tv.material3.ExperimentalTvMaterial3Api
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.components.FeaturedHero
import com.romeflix.tv.ui.tv.components.RequestInitialFocus
import com.romeflix.tv.ui.tv.components.TvEmptyState
import com.romeflix.tv.ui.tv.components.TvErrorScreen
import com.romeflix.tv.ui.tv.components.TvLoadingScreen
import com.romeflix.tv.ui.tv.components.TvMediaRow
import com.romeflix.tv.ui.tv.components.TvTopBar
import com.romeflix.tv.ui.tv.model.TvCardItem
import com.romeflix.tv.ui.tv.model.rawId
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.tvViewModel

@Composable
fun HomeRoute(
    onOpenItem: (String) -> Unit,
    onOpenSearch: () -> Unit,
    onOpenSettings: () -> Unit,
    onSwitchProfile: () -> Unit,
) {
    val vm = tvViewModel { deps: TvDependencies -> HomeViewModel(deps) }
    val state by vm.state.collectAsState()
    HomeScreen(
        state = state,
        onCardClick = { onOpenItem(it.rawId) },
        onOpenSearch = onOpenSearch,
        onOpenSettings = onOpenSettings,
        onSwitchProfile = onSwitchProfile,
        onRetry = vm::refresh,
    )
}

@Composable
fun HomeScreen(
    state: HomeViewModel.UiState,
    onCardClick: (TvCardItem) -> Unit,
    onOpenSearch: () -> Unit,
    onOpenSettings: () -> Unit,
    onSwitchProfile: () -> Unit,
    onRetry: () -> Unit,
) {
    when {
        state.loading && state.rows.isEmpty() -> TvLoadingScreen()
        state.error != null && state.rows.isEmpty() -> TvErrorScreen(state.error, onRetry = onRetry)
        state.rows.isEmpty() -> TvEmptyState(
            message = "Tu biblioteca está vacía. Añade medios a los discos del servidor y vuelve a escanear.",
        )
        else -> HomeContent(state, onCardClick, onOpenSearch, onOpenSettings, onSwitchProfile)
    }
}

@Composable
private fun HomeContent(
    state: HomeViewModel.UiState,
    onCardClick: (TvCardItem) -> Unit,
    onOpenSearch: () -> Unit,
    onOpenSettings: () -> Unit,
    onSwitchProfile: () -> Unit,
) {
    var featured by remember { mutableStateOf<TvCardItem?>(null) }
    LaunchedEffect(state.rows) {
        if (featured == null) featured = state.rows.firstOrNull()?.items?.firstOrNull()
    }
    val firstCardFocus = remember { FocusRequester() }
    RequestInitialFocus(firstCardFocus)

    TvLazyColumn(
        modifier = Modifier.fillMaxSize().background(RomeFlixTvColors.Background),
        contentPadding = PaddingValues(bottom = 40.dp),
        verticalArrangement = Arrangement.spacedBy(24.dp),
    ) {
        item(key = "topbar") {
            TvTopBar(
                profileAvatar = state.profileAvatar,
                profileName = state.profileName,
                onSearch = onOpenSearch,
                onSettings = onOpenSettings,
                onSwitchProfile = onSwitchProfile,
            )
        }
        item(key = "hero") {
            FeaturedHero(item = featured)
        }
        itemsIndexed(items = state.rows, key = { _, row -> row.key }) { index, row ->
            TvMediaRow(
                title = row.title,
                items = row.items,
                onCardClick = onCardClick,
                onCardFocused = { featured = it },
                firstItemFocusRequester = if (index == 0) firstCardFocus else null,
            )
        }
    }
}
