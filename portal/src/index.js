'use strict';

/**
 * HomeFlix WiFi setup portal (captive portal).
 *
 * Runs as root in setup mode, bound to port 80 on the 10.42.0.1 hotspot
 * (HOMEFLIX_PORTAL_PORT overrides; defaults to 8090 in mock mode).
 * DNS on the hotspot resolves every name to 10.42.0.1, and the OS-specific
 * connectivity-check endpoints below redirect to the portal UI so phones
 * and laptops pop up the "sign in to network" screen automatically.
 */

const path = require('path');
const express = require('express');
const network = require('./network');

const PORT = parseInt(process.env.HOMEFLIX_PORTAL_PORT, 10) || (network.MOCK ? 8090 : 80);
const PORTAL_URL = 'http://10.42.0.1/';
const MAX_SSID_BYTES = 32; // 802.11 limit
const MAX_PASSWORD_LENGTH = 64; // WPA passphrases are 8-63 chars; 64 = PSK hex

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

// --- Captive-portal detection endpoints (before static) --------------------
// Android, Apple, Windows and Firefox probe these URLs; a 302 to the portal
// makes the client OS show the captive-portal sign-in page.
const CAPTIVE_PATHS = [
  '/generate_204',
  '/gen_204',
  '/hotspot-detect.html',
  '/library/test/success.html',
  '/ncsi.txt',
  '/connecttest.txt',
  '/success.txt',
  '/canonical.html',
];
for (const captivePath of CAPTIVE_PATHS) {
  app.get(captivePath, (req, res) => {
    res.redirect(302, PORTAL_URL);
  });
}

// --- Static portal UI ------------------------------------------------------
app.use(express.static(path.join(__dirname, '..', 'web'), { index: 'index.html' }));

// --- API --------------------------------------------------------------------

app.get('/api/networks', async (req, res) => {
  try {
    const networks = await network.scanNetworks();
    res.json({ networks });
  } catch (err) {
    console.error('[portal] error al escanear redes:', err.message);
    res.status(500).json({ error: 'No se pudieron buscar redes WiFi. Inténtalo de nuevo.' });
  }
});

app.post('/api/connect', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const ssid = typeof body.ssid === 'string' ? body.ssid.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!ssid || Buffer.byteLength(ssid, 'utf8') > MAX_SSID_BYTES) {
    return res.status(400).json({ error: 'El nombre de la red no es válido' });
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(ssid)) {
    return res.status(400).json({ error: 'El nombre de la red no es válido' });
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ error: 'La contraseña es demasiado larga' });
  }

  const started = network.startConnect(ssid, password || null);
  if (!started) {
    return res.status(409).json({ error: 'Ya hay una conexión en curso' });
  }
  // Respond immediately; the nmcli sequence starts ~2 s later so this
  // response reaches the client before the hotspot goes down. The mDNS name
  // is derived from the real hostname so installs that keep a custom
  // hostname get accurate instructions (stock installs report homeflix.local).
  res.json({ status: 'connecting', hostname: `${network.getDevice().hostname}.local` });
});

app.get('/api/state', (req, res) => {
  res.json(network.getState());
});

app.get('/api/device', (req, res) => {
  res.json(network.getDevice());
});

// --- Fallbacks ---------------------------------------------------------------

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'No encontrado' });
  }
  // Hotspot DNS resolves every hostname to 10.42.0.1, so any stray request
  // (e.g. a browser reopening a random page) lands here: send it to the UI.
  res.redirect(302, network.MOCK ? '/' : PORTAL_URL);
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[portal] error interno:', err.message);
  if (res.headersSent) return;
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    return res.status(400).json({ error: 'Solicitud no válida' });
  }
  res.status(500).json({ error: 'Error interno del portal' });
});

app.listen(PORT, () => {
  console.log(
    `[portal] portal de configuración HomeFlix escuchando en el puerto ${PORT}` +
      (network.MOCK ? ' (modo simulado)' : '')
  );
});
