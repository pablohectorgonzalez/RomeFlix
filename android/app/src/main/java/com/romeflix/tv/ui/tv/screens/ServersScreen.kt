@file:OptIn(ExperimentalTvMaterial3Api::class, ExperimentalTvFoundationApi::class)

package com.romeflix.tv.ui.tv.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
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
import com.romeflix.tv.ui.tv.model.TvServer
import com.romeflix.tv.ui.tv.theme.RomeFlixTvColors
import com.romeflix.tv.ui.tv.tvViewModel

@Composable
fun ServersRoute(onServerSelected: () -> Unit) {
    val vm = tvViewModel { deps: TvDependencies -> ServersViewModel(deps) }
    val state by vm.state.collectAsState()
    ServersScreen(
        state = state,
        onSelect = { vm.selectServer(it, onServerSelected) },
        onRemove = vm::removeServer,
        onAddManual = { name, host, port -> vm.addManualServer(name, host, port, onServerSelected) },
        onAddMesh = { code -> vm.addMeshNode(code) {} },
    )
}

@Composable
fun ServersScreen(
    state: ServersViewModel.UiState,
    onSelect: (TvServer) -> Unit,
    onRemove: (TvServer) -> Unit,
    onAddManual: (name: String, host: String, port: Int) -> Unit,
    onAddMesh: (code: String) -> Unit,
) {
    var showManual by remember { mutableStateOf(false) }
    var showMesh by remember { mutableStateOf(false) }
    val firstFocus = remember { FocusRequester() }

    Box(Modifier.fillMaxSize().background(RomeFlixTvColors.Background)) {
        TvLazyColumn(
            modifier = Modifier.fillMaxSize().padding(horizontal = 96.dp),
            contentPadding = PaddingValues(vertical = 56.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                Column(Modifier.widthIn(max = 760.dp)) {
                    Text(
                        "Conéctate a RomeFlix",
                        style = MaterialTheme.typography.displaySmall,
                        color = RomeFlixTvColors.OnBackground,
                    )
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "Elige tu servidor en la red, añádelo por su dirección o entra en modo P2P con un código de invitación.",
                        style = MaterialTheme.typography.titleSmall,
                        color = RomeFlixTvColors.Muted,
                    )
                    Spacer(Modifier.height(28.dp))
                }
            }

            item { SectionLabel("Servidores en tu red") }
            if (state.discovered.isEmpty()) {
                item {
                    Text(
                        "Buscando servidores… Comprueba que el Pi esté encendido en la misma red.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = RomeFlixTvColors.Muted,
                        modifier = Modifier.padding(vertical = 8.dp),
                    )
                }
            } else {
                items(items = state.discovered, key = { it.baseUrl }) { server ->
                    TvListRow(
                        title = server.name,
                        subtitle = server.host,
                        leadingGlyph = "📺",
                        onClick = { onSelect(server) },
                        focusRequester = if (server == state.discovered.first()) firstFocus else null,
                    )
                }
            }

            if (state.saved.isNotEmpty()) {
                item { Spacer(Modifier.height(12.dp)) }
                item { SectionLabel("Guardados") }
                items(items = state.saved, key = { it.baseUrl }) { server ->
                    TvListRow(
                        title = server.name,
                        subtitle = server.baseUrl,
                        leadingGlyph = "💾",
                        trailing = "Mantén ▶ para conectar",
                        onClick = { onSelect(server) },
                    )
                }
            }

            item { Spacer(Modifier.height(20.dp)) }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    TvSecondaryButton(
                        text = "Añadir manualmente",
                        leadingGlyph = "＋",
                        onClick = { showManual = true },
                    )
                    TvSecondaryButton(
                        text = "Modo P2P",
                        leadingGlyph = "⇄",
                        onClick = { showMesh = true },
                    )
                }
            }
            state.message?.let { msg ->
                item {
                    Text(
                        msg,
                        style = MaterialTheme.typography.bodyMedium,
                        color = RomeFlixTvColors.Accent,
                        modifier = Modifier.padding(top = 14.dp),
                    )
                }
            }
        }

        if (state.discovered.isNotEmpty()) RequestInitialFocus(firstFocus)
    }

    if (showManual) {
        ManualServerDialog(
            busy = state.busy,
            onDismiss = { showManual = false },
            onConfirm = { name, host, port ->
                showManual = false
                onAddManual(name, host, port)
            },
        )
    }
    if (showMesh) {
        MeshCodeDialog(
            busy = state.busy,
            onDismiss = { showMesh = false },
            onConfirm = { code ->
                showMesh = false
                onAddMesh(code)
            },
        )
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text.uppercase(),
        style = MaterialTheme.typography.labelLarge,
        color = RomeFlixTvColors.Muted,
        modifier = Modifier.padding(bottom = 6.dp),
    )
}

@Composable
private fun ManualServerDialog(
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (name: String, host: String, port: Int) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var host by remember { mutableStateOf("") }
    var port by remember { mutableStateOf("80") }
    val hostFocus = remember { FocusRequester() }

    TvDialog(title = "Añadir servidor", onDismiss = onDismiss) {
        TvTextField(value = host, onValueChange = { host = it }, placeholder = "IP o nombre (ej. romeflix.local)", focusRequester = hostFocus)
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.width(360.dp)) {
                TvTextField(value = name, onValueChange = { name = it }, placeholder = "Nombre (opcional)")
            }
            Box(Modifier.width(140.dp)) {
                TvTextField(value = port, onValueChange = { port = it.filter { c -> c.isDigit() } }, placeholder = "Puerto")
            }
        }
        Spacer(Modifier.height(20.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            TvPrimaryButton(
                text = if (busy) "Conectando…" else "Conectar",
                onClick = { onConfirm(name, host, port.toIntOrNull() ?: 80) },
            )
            TvSecondaryButton(text = "Cancelar", onClick = onDismiss)
        }
        RequestInitialFocus(hostFocus)
    }
}

@Composable
private fun MeshCodeDialog(
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (code: String) -> Unit,
) {
    var code by remember { mutableStateOf("") }
    val codeFocus = remember { FocusRequester() }

    TvDialog(title = "Modo P2P — escribe el código del nodo", onDismiss = onDismiss) {
        Text(
            "Escribe el código de 8 caracteres del nodo (o un código RFX1-) para unirte al enjambre y reproducir directamente, sin depender del Pi.",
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
            TvPrimaryButton(
                text = if (busy) "Añadiendo…" else "Añadir nodo",
                onClick = { onConfirm(code) },
            )
            TvSecondaryButton(text = "Cancelar", onClick = onDismiss)
        }
        RequestInitialFocus(codeFocus)
    }
}
