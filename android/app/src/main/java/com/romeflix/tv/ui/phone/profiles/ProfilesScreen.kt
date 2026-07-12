package com.romeflix.tv.ui.phone.profiles

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.romeflix.tv.core.Profile
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.common.ErrorState
import com.romeflix.tv.ui.common.LoadingState
import com.romeflix.tv.ui.common.PrimaryButton
import com.romeflix.tv.ui.phone.support.RfxTopBar
import com.romeflix.tv.ui.phone.support.rfxTextFieldColors
import com.romeflix.tv.ui.phone.support.viewModelFactory
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant
import com.romeflix.tv.ui.theme.RfxSurface
import com.romeflix.tv.ui.theme.RfxSurfaceElevated

private val AVATAR_CHOICES = listOf("🍿", "🎬", "🎮", "🐱", "🦊", "🐼", "🚀", "🌮", "🎧", "👾", "🧙", "🦄")

@Composable
fun ProfilesScreen(
    container: AppContainer,
    onProfileChosen: () -> Unit,
    onBack: () -> Unit,
) {
    val vm: ProfilesViewModel = viewModel(factory = viewModelFactory { ProfilesViewModel(container) })
    val state by vm.state.collectAsState()
    var showCreate by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize()) {
        RfxTopBar(title = "¿Quién está viendo?", onBack = onBack)

        when (val s = state) {
            is ProfilesUiState.Loading -> LoadingState(Modifier.fillMaxSize(), "Cargando perfiles…")
            is ProfilesUiState.Error -> ErrorState(s.message, onRetry = vm::load)
            is ProfilesUiState.Ready -> {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 110.dp),
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(24.dp),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    items(items = s.profiles, key = { it.id }) { profile ->
                        ProfileTile(
                            profile = profile,
                            onClick = { vm.choose(profile) { onProfileChosen() } },
                            onLongClick = { vm.delete(profile) },
                        )
                    }
                    if (s.profiles.size < vm.maxProfiles) {
                        item { AddProfileTile(onClick = { showCreate = true }) }
                    }
                }
                s.error?.let {
                    Text(
                        it,
                        color = RfxAccent,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(horizontal = 24.dp, vertical = 8.dp),
                    )
                }
            }
        }
    }

    if (showCreate) {
        CreateProfileDialog(
            onDismiss = { showCreate = false },
            onCreate = { name, avatar ->
                vm.create(name, avatar)
                showCreate = false
            },
        )
    }
}

@Composable
private fun ProfileTile(profile: Profile, onClick: () -> Unit, onLongClick: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .clip(RoundedCornerShape(14.dp))
                .background(RfxSurface)
                .clickable(onClick = onClick),
            contentAlignment = Alignment.Center,
        ) {
            Text(profile.avatar.ifBlank { "🙂" }, fontSize = 44.sp)
        }
        Text(
            profile.name,
            color = RfxOnBackground,
            style = MaterialTheme.typography.bodyMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 8.dp),
        )
        TextButton(onClick = onLongClick) {
            Text("Borrar", color = RfxOnSurfaceVariant, style = MaterialTheme.typography.labelSmall)
        }
    }
}

@Composable
private fun AddProfileTile(onClick: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .clip(RoundedCornerShape(14.dp))
                .background(RfxSurfaceElevated)
                .clickable(onClick = onClick),
            contentAlignment = Alignment.Center,
        ) {
            Text("＋", color = RfxOnSurfaceVariant, fontSize = 44.sp)
        }
        Text(
            "Añadir perfil",
            color = RfxOnSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(top = 8.dp),
        )
    }
}

@Composable
private fun CreateProfileDialog(onDismiss: () -> Unit, onCreate: (String, String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var avatar by remember { mutableStateOf(AVATAR_CHOICES.first()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = RfxSurface,
        title = { Text("Nuevo perfil", color = RfxOnBackground) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    singleLine = true,
                    label = { Text("Nombre") },
                    modifier = Modifier.fillMaxWidth(),
                    colors = rfxTextFieldColors(),
                )
                Text("Avatar", color = RfxOnSurfaceVariant, style = MaterialTheme.typography.labelMedium)
                // A compact horizontally-scrolling selection of emoji avatars.
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    AVATAR_CHOICES.forEach { emoji ->
                        val selected = emoji == avatar
                        Box(
                            modifier = Modifier
                                .size(44.dp)
                                .clip(CircleShape)
                                .background(if (selected) RfxAccent else RfxSurfaceElevated)
                                .clickable { avatar = emoji },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(emoji, fontSize = 22.sp, textAlign = TextAlign.Center)
                        }
                    }
                }
            }
        },
        confirmButton = {
            PrimaryButton(
                label = "Crear",
                enabled = name.isNotBlank(),
                onClick = { onCreate(name, avatar) },
            )
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancelar", color = RfxOnSurfaceVariant) }
        },
    )
}
