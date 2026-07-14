@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.tv.foundation.ExperimentalTvFoundationApi
import androidx.tv.foundation.lazy.list.TvLazyColumn
import androidx.tv.foundation.lazy.list.items
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.romeflix.tv.ui.tv.TvDependencies
import com.romeflix.tv.ui.tv.components.RequestInitialFocus
import com.romeflix.tv.ui.tv.components.TvDialog
import com.romeflix.tv.ui.tv.components.TvListRow
import com.romeflix.tv.ui.tv.components.TvPrimaryButton
import com.romeflix.tv.ui.tv.components.TvSecondaryButton
import com.romeflix.tv.ui.tv.components.TvTextField
import com.romeflix.tv.ui.tv.model.TvMeshNode
import com.romeflix.tv.ui.tv.model.TvServer
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.tvViewModel

@Composable
fun SettingsRoute(
    onGoProfiles: () -> Unit,
    onGoServers: () -> Unit,
    onManageServers: () -> Unit,
) {
    val vm = tvViewModel { deps: TvDependencies -> SettingsViewModel(deps) }
    val state by vm.state.collectAsState()
    SettingsScreen(
        state = state,
        onRescan = vm::rescan,
        onRefreshMetadata = vm::refreshMetadata,
        onToggleMetadata = vm::toggleMetadata,
        onSwitchServer = vm::switchServer,
        onAddMesh = vm::addMeshNode,
        onRemoveMesh = vm::removeMeshNode,
        onManageServers = onManageServers,
        onSwitchProfile = { vm.switchProfile(onGoProfiles) },
        onSignOut = { vm.signOut(onGoServers) },
    )
}

@Composable
fun SettingsScreen(
    state: SettingsViewModel.UiState,
    onRescan: () -> Unit,
    onRefreshMetadata: () -> Unit,
    onToggleMetadata: () -> Unit,
    onSwitchServer: (TvServer) -> Unit,
    onAddMesh: (String) -> Unit,
    onRemoveMesh: (TvMeshNode) -> Unit,
    onManageServers: () -> Unit,
    onSwitchProfile: () -> Unit,
    onSignOut: () -> Unit,
) {
    val firstFocus = remember { FocusRequester() }
    var showAddMesh by remember { mutableStateOf(false) }
    var pendingRemoveMesh by remember { mutableStateOf<TvMeshNode?>(null) }

    Box(Modifier.fillMaxSize().background(RomeFlixTvColors.Background)) {
        TvLazyColumn(
            modifier = Modifier.fillMaxSize().padding(horizontal = 96.dp).widthIn(max = 900.dp),
            contentPadding = PaddingValues(vertical = 48.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item {
                Text(
                    "Ajustes",
                    style = MaterialTheme.typography.displaySmall,
                    color = RomeFlixTvColors.OnBackground,
                )
                Spacer(Modifier.height(4.dp))
                val subtitle = buildList {
                    state.serverName?.let { add(it) }
                    state.version?.let { add("v$it") }
                    state.itemCount?.let { add("$it elementos") }
                    state.driveCount?.let { add(if (it == 1) "1 disco" else "$it discos") }
                }.joinToString("   ·   ")
                if (subtitle.isNotBlank()) {
                    Text(subtitle, style = MaterialTheme.typography.titleSmall, color = RomeFlixTvColors.Muted)
                }
                Spacer(Modifier.height(20.dp))
            }

            item { SectionHeader("Biblioteca") }
            item {
                TvListRow(
                    title = "Re-escanear biblioteca",
                    subtitle = if (state.scanning) "Escaneo en curso…" else "Buscar cambios en los discos",
                    leadingGlyph = "🔄",
                    onClick = onRescan,
                    focusRequester = firstFocus,
                )
            }
            item {
                TvListRow(
                    title = "Actualizar metadatos",
                    subtitle = "Volver a consultar TMDB/MAL para pósters y sinopsis",
                    leadingGlyph = "🎞",
                    onClick = onRefreshMetadata,
                )
            }
            item {
                TvListRow(
                    title = "Enriquecido de metadatos",
                    subtitle = "Descargar arte y datos de TMDB automáticamente",
                    leadingGlyph = "✨",
                    trailing = if (state.metadataEnabled) "Activado" else "Desactivado",
                    onClick = onToggleMetadata,
                )
            }

            item { Spacer(Modifier.height(14.dp)) }
            item { SectionHeader("Servidores") }
            items(items = state.servers, key = { it.baseUrl }) { server ->
                TvListRow(
                    title = server.name,
                    subtitle = server.baseUrl,
                    leadingGlyph = if (server.baseUrl == state.activeBaseUrl) "📺" else "💾",
                    trailing = if (server.baseUrl == state.activeBaseUrl) "Activo" else null,
                    onClick = { onSwitchServer(server) },
                )
            }
            item {
                TvListRow(
                    title = "Añadir o gestionar servidores",
                    leadingGlyph = "＋",
                    onClick = onManageServers,
                )
            }

            item { Spacer(Modifier.height(14.dp)) }
            item { SectionHeader("Nodos P2P (malla)") }
            if (state.meshNodes.isEmpty()) {
                item {
                    Text(
                        "No hay nodos P2P. Añade uno con el código de 8 caracteres de otro nodo para reproducir sin depender del servidor.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = RomeFlixTvColors.Muted,
                        modifier = Modifier.padding(vertical = 6.dp),
                    )
                }
            } else {
                items(items = state.meshNodes, key = { it.id }) { node ->
                    TvListRow(
                        title = node.name,
                        subtitle = node.itemCount?.let { "$it elementos compartidos" },
                        leadingGlyph = "⇄",
                        trailing = if (node.online) "En línea" else "Sin conexión",
                        onClick = { pendingRemoveMesh = node },
                    )
                }
            }
            item {
                TvListRow(
                    title = "Añadir nodo P2P",
                    leadingGlyph = "＋",
                    onClick = { showAddMesh = true },
                )
            }

            item { Spacer(Modifier.height(14.dp)) }
            item { SectionHeader("Cuenta") }
            item {
                TvListRow(title = "Cambiar de perfil", leadingGlyph = "👥", onClick = onSwitchProfile)
            }
            item {
                TvListRow(title = "Desconectar servidor", leadingGlyph = "⎋", onClick = onSignOut)
            }

            state.message?.let { msg ->
                item {
                    Spacer(Modifier.height(10.dp))
                    Text(msg, style = MaterialTheme.typography.bodyMedium, color = RomeFlixTvColors.Accent)
                }
            }
        }
    }

    RequestInitialFocus(firstFocus)

    if (showAddMesh) {
        AddMeshDialog(
            onDismiss = { showAddMesh = false },
            onConfirm = {
                showAddMesh = false
                onAddMesh(it)
            },
        )
    }
    pendingRemoveMesh?.let { node ->
        TvDialog(title = "¿Quitar nodo P2P?", onDismiss = { pendingRemoveMesh = null }) {
            Text(
                "Dejarás de ver los elementos compartidos por «${node.name}».",
                style = MaterialTheme.typography.bodyMedium,
                color = RomeFlixTvColors.Muted,
            )
            Spacer(Modifier.height(20.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                TvPrimaryButton(text = "Quitar", onClick = {
                    onRemoveMesh(node)
                    pendingRemoveMesh = null
                })
                TvSecondaryButton(text = "Cancelar", onClick = { pendingRemoveMesh = null })
            }
        }
    }
}

@Composable
private fun SectionHeader(text: String) {
    Text(
        text.uppercase(),
        style = MaterialTheme.typography.labelLarge,
        color = RomeFlixTvColors.Muted,
        modifier = Modifier.padding(bottom = 6.dp),
    )
}

@Composable
private fun AddMeshDialog(onDismiss: () -> Unit, onConfirm: (String) -> Unit) {
    var code by remember { mutableStateOf("") }
    val codeFocus = remember { FocusRequester() }
    TvDialog(title = "Añadir nodo P2P", onDismiss = onDismiss) {
        Text(
            "Escribe el código de 8 caracteres del nodo para unirte al enjambre.",
            style = MaterialTheme.typography.bodyMedium,
            color = RomeFlixTvColors.Muted,
        )
        Spacer(Modifier.height(14.dp))
        TvTextField(
            value = code,
            onValueChange = { code = it },
            placeholder = "8 caracteres o RFX1-…",
            focusRequester = codeFocus,
            imeAction = ImeAction.Done,
            onImeAction = { onConfirm(code) },
        )
        Spacer(Modifier.height(20.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            TvPrimaryButton(text = "Añadir", onClick = { onConfirm(code) })
            TvSecondaryButton(text = "Cancelar", onClick = onDismiss)
        }
        RequestInitialFocus(codeFocus)
    }
}
