package com.romeflix.tv.ui.phone.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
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
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.romeflix.tv.core.MeshNode
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.common.PrimaryButton
import com.romeflix.tv.ui.common.SecondaryButton
import com.romeflix.tv.ui.phone.support.RfxTopBar
import com.romeflix.tv.ui.phone.support.rfxTextFieldColors
import com.romeflix.tv.ui.phone.support.viewModelFactory
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant
import com.romeflix.tv.ui.theme.RfxSurface

@Composable
fun SettingsScreen(
    container: AppContainer,
    onManageServers: () -> Unit,
    onBack: () -> Unit,
) {
    val vm: SettingsViewModel = viewModel(factory = viewModelFactory { SettingsViewModel(container) })
    val state by vm.state.collectAsState()

    Column(modifier = Modifier.fillMaxSize()) {
        RfxTopBar(title = "Ajustes", onBack = onBack)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            state.notice?.let { Notice(it, vm::clearNotice) }
            state.error?.let { Text(it, color = RfxAccent, style = MaterialTheme.typography.bodyMedium) }

            SettingsCard(title = "Servidor") {
                Text(state.serverName ?: "—", color = RfxOnBackground, style = MaterialTheme.typography.titleMedium)
                state.baseUrl?.let { Text(it, color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodySmall) }
                state.status?.let { status ->
                    Text(
                        text = "${status.itemCount} elementos" + if (status.scanning) " · escaneando…" else "",
                        color = RfxOnSurfaceVariant,
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 8.dp)) {
                    PrimaryButton(label = "Re-escanear", glyph = "↻", onClick = vm::rescan)
                    SecondaryButton(label = "Cambiar servidor", onClick = onManageServers)
                }
            }

            SettingsCard(title = "Metadatos") {
                val enabled = state.status?.metadata?.enabled == true
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Enriquecer con TMDB/MAL", color = RfxOnBackground, style = MaterialTheme.typography.bodyLarge)
                        state.status?.metadata?.provider?.let {
                            Text("Proveedor: $it", color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    Switch(
                        checked = enabled,
                        onCheckedChange = { vm.setMetadataEnabled(it) },
                        colors = SwitchDefaults.colors(checkedTrackColor = RfxAccent),
                    )
                }
                SecondaryButton(
                    label = "Actualizar metadatos ahora",
                    onClick = vm::refreshMetadata,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }

            SettingsCard(title = "Nodos P2P (malla)") {
                if (state.peers.isNotEmpty()) {
                    Text(
                        "${state.peers.size} pares conectados en el servidor",
                        color = RfxOnSurfaceVariant,
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                if (state.nodes.isEmpty()) {
                    Text(
                        "No hay nodos directos. Pega un código RFX1- para añadir uno.",
                        color = RfxOnSurfaceVariant,
                        style = MaterialTheme.typography.bodySmall,
                    )
                } else {
                    state.nodes.forEach { node -> NodeRow(node, onRemove = { vm.removeNode(node) }) }
                }
                AddNodeField(onAdd = vm::addNode)
            }

            SettingsCard(title = "Versión") {
                Text(
                    "Servidor: ${state.status?.version ?: "—"}",
                    color = RfxOnSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall,
                )
                Text("Cliente: RomeFlix para Android", color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun SettingsCard(title: String, content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(RfxSurface)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            title.uppercase(),
            color = RfxOnSurfaceVariant,
            style = MaterialTheme.typography.labelMedium,
            modifier = Modifier.padding(bottom = 4.dp),
        )
        content()
    }
}

@Composable
private fun NodeRow(node: MeshNode, onRemove: () -> Unit) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(modifier = Modifier.weight(1f)) {
            Text(node.name, color = RfxOnBackground, style = MaterialTheme.typography.bodyLarge)
            Text(node.node8, color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        }
        TextButton(onClick = onRemove) { Text("Quitar", color = RfxOnSurfaceVariant) }
    }
}

@Composable
private fun AddNodeField(onAdd: (String) -> Unit) {
    var code by remember { mutableStateOf("") }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
        OutlinedTextField(
            value = code,
            onValueChange = { code = it },
            singleLine = true,
            label = { Text("Código RFX1-…") },
            modifier = Modifier.fillMaxWidth(),
            colors = rfxTextFieldColors(),
        )
        SecondaryButton(
            label = "Añadir nodo",
            glyph = "⇆",
            enabled = code.isNotBlank(),
            onClick = {
                onAdd(code)
                code = ""
            },
        )
    }
}

@Composable
private fun Notice(message: String, onDismiss: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(RfxAccent.copy(alpha = 0.15f))
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(message, color = RfxOnBackground, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
        TextButton(onClick = onDismiss) { Text("OK", color = RfxAccent) }
    }
}
