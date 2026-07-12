@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.foundation.ExperimentalTvFoundationApi
import androidx.tv.foundation.lazy.list.TvLazyRow
import androidx.tv.foundation.lazy.list.items
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.components.RequestInitialFocus
import com.romeflix.tv.ui.tv.components.TvDialog
import com.romeflix.tv.ui.tv.components.TvErrorScreen
import com.romeflix.tv.ui.tv.components.TvLoadingScreen
import com.romeflix.tv.ui.tv.components.TvPrimaryButton
import com.romeflix.tv.ui.tv.components.TvSecondaryButton
import com.romeflix.tv.ui.tv.components.TvTextField
import com.romeflix.tv.ui.tv.model.TvProfile
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.tvViewModel

private val AVATAR_CHOICES = listOf(
    "😀", "🦊", "🐼", "🐵", "🦁", "🐯", "🐸", "🐙", "👾", "🚀", "🎬", "⭐", "🌙", "🍿", "🎧", "🐺",
)
private const val MAX_PROFILES = 8

@Composable
fun ProfilesRoute(onProfileSelected: () -> Unit) {
    val vm = tvViewModel { deps: TvDependencies -> ProfilesViewModel(deps) }
    val state by vm.state.collectAsState()
    ProfilesScreen(
        state = state,
        onSelect = { vm.selectProfile(it, onProfileSelected) },
        onCreate = vm::createProfile,
        onDelete = vm::deleteProfile,
        onRetry = vm::retry,
    )
}

@Composable
fun ProfilesScreen(
    state: ProfilesViewModel.UiState,
    onSelect: (TvProfile) -> Unit,
    onCreate: (name: String, avatar: String) -> Unit,
    onDelete: (TvProfile) -> Unit,
    onRetry: () -> Unit,
) {
    when {
        state.loading && state.profiles.isEmpty() -> TvLoadingScreen()
        state.error != null && state.profiles.isEmpty() -> TvErrorScreen(state.error, onRetry = onRetry)
        else -> ProfilesContent(state, onSelect, onCreate, onDelete)
    }
}

@Composable
private fun ProfilesContent(
    state: ProfilesViewModel.UiState,
    onSelect: (TvProfile) -> Unit,
    onCreate: (name: String, avatar: String) -> Unit,
    onDelete: (TvProfile) -> Unit,
) {
    var manageMode by remember { mutableStateOf(false) }
    var showAdd by remember { mutableStateOf(false) }
    var pendingDelete by remember { mutableStateOf<TvProfile?>(null) }
    val firstFocus = remember { FocusRequester() }

    Column(
        modifier = Modifier.fillMaxSize().background(RomeFlixTvColors.Background),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            if (manageMode) "Gestionar perfiles" else "¿Quién está viendo?",
            style = MaterialTheme.typography.displaySmall,
            color = RomeFlixTvColors.OnBackground,
        )
        Spacer(Modifier.height(36.dp))
        TvLazyRow(
            contentPadding = PaddingValues(horizontal = 96.dp),
            horizontalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            items(items = state.profiles, key = { it.id }) { profile ->
                ProfileTile(
                    avatar = profile.avatar,
                    name = profile.name,
                    danger = manageMode,
                    onClick = { if (manageMode) pendingDelete = profile else onSelect(profile) },
                    focusRequester = if (profile == state.profiles.firstOrNull()) firstFocus else null,
                )
            }
            if (!manageMode && state.profiles.size < MAX_PROFILES) {
                item(key = "add") {
                    ProfileTile(
                        avatar = "＋",
                        name = "Añadir perfil",
                        onClick = { showAdd = true },
                        focusRequester = if (state.profiles.isEmpty()) firstFocus else null,
                    )
                }
            }
        }
        Spacer(Modifier.height(40.dp))
        TvSecondaryButton(
            text = if (manageMode) "Listo" else "Gestionar perfiles",
            leadingGlyph = if (manageMode) "✓" else "✎",
            onClick = { manageMode = !manageMode },
        )
    }

    RequestInitialFocus(firstFocus)

    if (showAdd) {
        AddProfileDialog(
            busy = state.busy,
            onDismiss = { showAdd = false },
            onConfirm = { name, avatar ->
                showAdd = false
                onCreate(name, avatar)
            },
        )
    }
    pendingDelete?.let { profile ->
        TvDialog(title = "¿Borrar perfil?", onDismiss = { pendingDelete = null }) {
            Text(
                "Se eliminará el perfil «${profile.name}» y su historial de progreso.",
                style = MaterialTheme.typography.bodyMedium,
                color = RomeFlixTvColors.Muted,
            )
            Spacer(Modifier.height(20.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                TvPrimaryButton(text = "Borrar", onClick = {
                    onDelete(profile)
                    pendingDelete = null
                })
                TvSecondaryButton(text = "Cancelar", onClick = { pendingDelete = null })
            }
        }
    }
}

@Composable
private fun ProfileTile(
    avatar: String,
    name: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    danger: Boolean = false,
    focusRequester: FocusRequester? = null,
) {
    val shape = RoundedCornerShape(16.dp)
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = modifier.width(150.dp)) {
        Card(
            onClick = onClick,
            modifier = Modifier
                .size(140.dp)
                .let { if (focusRequester != null) it.focusRequester(focusRequester) else it },
            shape = CardDefaults.shape(shape),
            scale = CardDefaults.scale(focusedScale = 1.08f),
            colors = CardDefaults.colors(containerColor = RomeFlixTvColors.SurfaceVariant),
            border = CardDefaults.border(
                focusedBorder = Border(
                    BorderStroke(3.dp, if (danger) RomeFlixTvColors.Accent else RomeFlixTvColors.OnBackground),
                    shape = shape,
                ),
            ),
        ) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(if (danger) "🗑" else avatar, style = MaterialTheme.typography.displayMedium)
            }
        }
        Spacer(Modifier.height(10.dp))
        Text(
            name,
            style = MaterialTheme.typography.titleSmall,
            color = RomeFlixTvColors.OnBackground,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun AddProfileDialog(
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (name: String, avatar: String) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var avatar by remember { mutableStateOf(AVATAR_CHOICES.first()) }
    val nameFocus = remember { FocusRequester() }

    TvDialog(title = "Nuevo perfil", onDismiss = onDismiss) {
        TvTextField(value = name, onValueChange = { name = it }, placeholder = "Nombre", focusRequester = nameFocus)
        Spacer(Modifier.height(18.dp))
        Text("Elige un avatar", style = MaterialTheme.typography.labelLarge, color = RomeFlixTvColors.Muted)
        Spacer(Modifier.height(10.dp))
        TvLazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(items = AVATAR_CHOICES, key = { it }) { emoji ->
                EmojiChip(emoji = emoji, selected = emoji == avatar, onClick = { avatar = emoji })
            }
        }
        Spacer(Modifier.height(22.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            TvPrimaryButton(
                text = if (busy) "Creando…" else "Crear perfil",
                onClick = { onConfirm(name, avatar) },
            )
            TvSecondaryButton(text = "Cancelar", onClick = onDismiss)
        }
        RequestInitialFocus(nameFocus)
    }
}

@Composable
private fun EmojiChip(emoji: String, selected: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    Card(
        onClick = onClick,
        modifier = Modifier.size(64.dp),
        shape = CardDefaults.shape(shape),
        scale = CardDefaults.scale(focusedScale = 1.12f),
        colors = CardDefaults.colors(
            containerColor = if (selected) RomeFlixTvColors.Accent else RomeFlixTvColors.SurfaceVariant,
        ),
        border = CardDefaults.border(
            focusedBorder = Border(BorderStroke(2.dp, RomeFlixTvColors.OnBackground), shape = shape),
        ),
    ) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(emoji, style = MaterialTheme.typography.headlineSmall)
        }
    }
}
