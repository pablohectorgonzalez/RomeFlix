package com.romeflix.tv.ui.phone.servers

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.romeflix.tv.core.DiscoveredServer
import com.romeflix.tv.core.ServerConnection
import com.romeflix.tv.di.AppContainer
import com.romeflix.tv.ui.common.PrimaryButton
import com.romeflix.tv.ui.common.SecondaryButton
import com.romeflix.tv.ui.phone.support.rfxTextFieldColors
import com.romeflix.tv.ui.phone.support.viewModelFactory
import com.romeflix.tv.ui.theme.RfxAccent
import com.romeflix.tv.ui.theme.RfxOnBackground
import com.romeflix.tv.ui.theme.RfxOnSurfaceVariant
import com.romeflix.tv.ui.theme.RfxSurface

/**
 * Onboarding / server picker. Lists mDNS-discovered RomeFlix servers and saved
 * ones, lets the user add a server by host/IP, or paste an RFX1- code to add a
 * direct P2P node. Connecting to a server calls [onConnected] (→ profiles);
 * adding a P2P node calls [onP2pConnected] (→ the shared P2P catalog).
 */
@Composable
fun ServersScreen(
    container: AppContainer,
    onConnected: () -> Unit,
    onP2pConnected: () -> Unit,
) {
    val vm: ServersViewModel = viewModel(factory = viewModelFactory { ServersViewModel(container) })
    val state by vm.state.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text("RomeFlix", color = RfxAccent, style = MaterialTheme.typography.displaySmall)
        Text(
            "Elige tu servidor de la red o añade uno manualmente.",
            color = RfxOnSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
        )

        state.error?.let { message ->
            ErrorBanner(message = message, onDismiss = vm::clearError)
        }

        if (state.saved.isNotEmpty()) {
            SectionLabel("Guardados")
            state.saved.forEach { server ->
                ServerRow(
                    title = server.name,
                    subtitle = server.baseUrl,
                    enabled = !state.connecting,
                    onClick = { vm.connectSaved(server) { onConnected() } },
                    onRemove = { vm.removeSaved(server) },
                )
            }
        }

        SectionLabel(if (state.discovered.isEmpty()) "Buscando servidores…" else "Descubiertos en la red")
        if (state.discovered.isEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                CircularProgressIndicator(color = RfxAccent, strokeWidth = 2.dp, modifier = Modifier.height(18.dp))
                Text("Escaneando mDNS…", color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
        } else {
            state.discovered.forEach { server: DiscoveredServer ->
                ServerRow(
                    title = server.name,
                    subtitle = "${server.host}:${server.port}",
                    enabled = !state.connecting,
                    onClick = { vm.connectDiscovered(server) { onConnected() } },
                )
            }
        }

        ManualServerForm(enabled = !state.connecting, onSubmit = { host -> vm.connectManual(host) { onConnected() } })
        P2pCodeForm(enabled = !state.connecting, onSubmit = { code -> vm.addP2pCode(code, onServer = onConnected, onP2p = onP2pConnected) })

        if (state.connecting) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                CircularProgressIndicator(color = RfxAccent, strokeWidth = 2.dp, modifier = Modifier.height(18.dp))
                Text("Conectando…", color = RfxOnSurfaceVariant)
            }
        }
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text = text.uppercase(),
        color = RfxOnSurfaceVariant,
        style = MaterialTheme.typography.labelMedium,
        modifier = Modifier.padding(top = 8.dp),
    )
}

@Composable
private fun ServerRow(
    title: String,
    subtitle: String,
    enabled: Boolean,
    onClick: () -> Unit,
    onRemove: (() -> Unit)? = null,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(RfxSurface)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, color = RfxOnBackground, style = MaterialTheme.typography.titleMedium)
            Text(subtitle, color = RfxOnSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        }
        if (onRemove != null) {
            TextButton(onClick = onRemove) { Text("Quitar", color = RfxOnSurfaceVariant) }
        }
        Text("›", color = RfxOnSurfaceVariant, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(start = 8.dp))
    }
}

@Composable
private fun ManualServerForm(enabled: Boolean, onSubmit: (String) -> Unit) {
    var host by rememberSaveable { mutableStateOf("") }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionLabel("Añadir manualmente")
        OutlinedTextField(
            value = host,
            onValueChange = { host = it },
            singleLine = true,
            label = { Text("Host o IP (ej. 192.168.1.50)") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth(),
            colors = rfxTextFieldColors(),
        )
        PrimaryButton(
            label = "Conectar",
            glyph = "＋",
            enabled = enabled && host.isNotBlank(),
            onClick = { onSubmit(host) },
        )
    }
}

@Composable
private fun P2pCodeForm(enabled: Boolean, onSubmit: (String) -> Unit) {
    var code by rememberSaveable { mutableStateOf("") }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionLabel("Modo P2P (sin servidor)")
        Text(
            "Escribe el código de 8 caracteres del nodo (o un código RFX1-). En tu red se conecta directo al nodo; fuera de ella, por la malla P2P.",
            color = RfxOnSurfaceVariant,
            style = MaterialTheme.typography.bodySmall,
        )
        OutlinedTextField(
            value = code,
            onValueChange = { code = it },
            singleLine = true,
            label = { Text("Código del nodo (8 caracteres)") },
            modifier = Modifier.fillMaxWidth(),
            colors = rfxTextFieldColors(),
        )
        SecondaryButton(
            label = "Añadir nodo P2P",
            glyph = "⇆",
            enabled = enabled && code.isNotBlank(),
            onClick = { onSubmit(code) },
        )
    }
}

@Composable
private fun ErrorBanner(message: String, onDismiss: () -> Unit) {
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

