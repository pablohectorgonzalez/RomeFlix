'use strict';

/**
 * nmcli wrapper for the HomeFlix WiFi setup portal.
 *
 * Runs as root in setup mode. All external commands are executed with
 * execFile and an argument array — never through a shell — so SSIDs and
 * passwords are passed verbatim without any injection risk.
 *
 * Mock mode (HOMEFLIX_PORTAL_MOCK=1) simulates nmcli for development on any
 * machine: realistic fake networks, a connection that takes ~5 s and fails
 * when the password is exactly "fail".
 */

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MOCK = process.env.HOMEFLIX_PORTAL_MOCK === '1';

const HOTSPOT_CONNECTION = 'homeflix-hotspot';
const HOTSPOT_SSID = 'HomeFlix-Setup';
const CONNECT_TIMEOUT_MS = 45000;
const CONNECT_DELAY_MS = 2000; // delay so the HTTP response reaches the client first
const SERVICE_SWITCH_DELAY_MS = 3000; // delay so /api/state can still be answered

let pkgVersion = '1.0.0';
try {
  pkgVersion = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')
  ).version || pkgVersion;
} catch (err) {
  // keep the default version if package.json is unreadable
}

// Portal state machine: hotspot -> connecting -> connected | failed
const state = {
  mode: 'hotspot',
  ssid: null,
  ip: null,
  lastError: null,
};

/** Promisified execFile that never goes through a shell. */
function run(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { timeout: 15000, maxBuffer: 1024 * 1024, ...options },
      (error, stdout, stderr) => {
        if (error) {
          error.stdout = stdout;
          error.stderr = stderr;
          reject(error);
        } else {
          resolve({ stdout, stderr });
        }
      }
    );
  });
}

/**
 * Split one line of `nmcli -t` output into fields.
 * Fields are separated by ":" and nmcli escapes literal ":" and "\" inside
 * values as "\:" and "\\", so a plain split(':') would corrupt SSIDs.
 */
function splitTerse(line) {
  const fields = [];
  let current = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && i + 1 < line.length) {
      current += line[i + 1];
      i++;
    } else if (ch === ':') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Parse `nmcli -t -f SSID,SIGNAL,SECURITY dev wifi list` output into a
 * deduplicated network list: best signal per SSID, no empty SSIDs, the
 * setup hotspot itself excluded, sorted by signal descending.
 */
function parseNetworkList(raw) {
  const bySsid = new Map();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    const fields = splitTerse(line);
    if (fields.length < 3) continue;
    // SIGNAL and SECURITY never contain ":", so any extra separators belong
    // to the SSID (defensive against unescaped output).
    const security = fields[fields.length - 1].trim();
    const signalRaw = fields[fields.length - 2].trim();
    const ssid = fields.slice(0, fields.length - 2).join(':');

    if (!ssid || ssid === HOTSPOT_SSID) continue;
    let signal = parseInt(signalRaw, 10);
    if (!Number.isFinite(signal)) signal = 0;
    signal = Math.max(0, Math.min(100, signal));
    const normalizedSecurity = security === '--' ? '' : security;

    const existing = bySsid.get(ssid);
    if (!existing || signal > existing.signal) {
      bySsid.set(ssid, { ssid, signal, security: normalizedSecurity });
    }
  }
  return Array.from(bySsid.values()).sort((a, b) => b.signal - a.signal);
}

/** Find the first WiFi device known to NetworkManager (usually wlan0). */
async function getWifiDevice() {
  const { stdout } = await run('nmcli', ['-t', '-f', 'DEVICE,TYPE', 'dev', 'status']);
  for (const line of stdout.split('\n')) {
    const fields = splitTerse(line);
    if (fields.length >= 2 && fields[1] === 'wifi' && fields[0]) return fields[0];
  }
  return 'wlan0';
}

/** Best-effort lookup of the IPv4 address of the WiFi device. */
async function getWifiIp() {
  const device = await getWifiDevice();
  const { stdout } = await run('nmcli', ['-t', '-f', 'IP4.ADDRESS', 'dev', 'show', device]);
  for (const line of stdout.split('\n')) {
    const fields = splitTerse(line);
    if (fields.length >= 2 && fields[1]) {
      return fields[1].split('/')[0];
    }
  }
  return null;
}

/** Translate an nmcli failure into a human-readable Spanish message. */
function describeConnectError(err) {
  const text = `${err.stderr || ''} ${err.stdout || ''} ${err.message || ''}`;
  if (err.killed || /timed?[ -]?out/i.test(text)) {
    return 'Se agotó el tiempo de espera al conectar. Comprueba que la red esté al alcance.';
  }
  if (/secrets?|password|passphrase|802-11-wireless-security|pre-?shared|auth/i.test(text)) {
    return 'Contraseña incorrecta';
  }
  if (/no network with ssid|not found|no se encontr/i.test(text)) {
    return 'No se encontró la red. Vuelve a escanear e inténtalo de nuevo.';
  }
  return 'No se pudo conectar a la red. Inténtalo de nuevo.';
}

/**
 * After a successful connection, hand control over to the main server.
 * Deferred so the portal can still answer /api/state for a few seconds.
 *
 * Order matters: `systemctl start homeflix.service` stops this very process
 * (both services declare Conflicts=), so everything else must run first.
 * This achieves the same end state as `disable --now homeflix-portal`
 * followed by `enable + start homeflix` without killing ourselves halfway.
 */
function scheduleServiceSwitch() {
  setTimeout(async () => {
    try {
      await run('systemctl', ['enable', 'homeflix.service']);
      await run('systemctl', ['disable', 'homeflix-portal.service']);
      await run('systemctl', ['start', 'homeflix.service']);
    } catch (err) {
      // If we were killed by the Conflicts= stop, this never logs — fine.
      console.error('[portal] error al cambiar de servicio:', err.message);
    }
  }, SERVICE_SWITCH_DELAY_MS);
}

/** Real connection sequence via nmcli. */
async function performConnect(ssid, password) {
  try {
    // Bring the hotspot down first; ignore failure (it may already be down).
    await run('nmcli', ['con', 'down', HOTSPOT_CONNECTION]).catch(() => {});

    const args = ['dev', 'wifi', 'connect', ssid];
    if (password) args.push('password', password);
    await run('nmcli', args, { timeout: CONNECT_TIMEOUT_MS });

    state.ip = await getWifiIp().catch(() => null);
    state.mode = 'connected';
    state.lastError = null;
    console.log(`[portal] conectado a "${ssid}", traspasando el control a homeflix.service`);
    scheduleServiceSwitch();
  } catch (err) {
    state.lastError = describeConnectError(err);
    console.error(`[portal] fallo al conectar a "${ssid}": ${state.lastError}`);
    // Remove the half-created connection profile (nmcli names it after the
    // SSID) and restore the hotspot so the user can try again.
    await run('nmcli', ['con', 'delete', ssid]).catch(() => {});
    await run('nmcli', ['con', 'up', HOTSPOT_CONNECTION]).catch(() => {});
    state.mode = 'failed';
    state.ssid = null;
    state.ip = null;
  }
}

// ---------------------------------------------------------------------------
// Mock mode
// ---------------------------------------------------------------------------

const MOCK_NETWORKS = [
  { ssid: 'MiCasa WiFi', signal: 88, security: 'WPA2' },
  { ssid: 'MOVISTAR_PLUS_2E4A', signal: 74, security: 'WPA1 WPA2' },
  { ssid: 'Fibra: Casa de Ana', signal: 66, security: 'WPA2' }, // ":" exercises terse escaping
  { ssid: 'Cafetería Libre', signal: 57, security: '' },
  { ssid: 'MiCasa WiFi', signal: 41, security: 'WPA2' }, // duplicate, must be deduplicated
  { ssid: HOTSPOT_SSID, signal: 100, security: '' }, // must be filtered out
  { ssid: '', signal: 45, security: 'WPA2' }, // empty SSID, must be filtered out
  { ssid: 'Vecinos-5G', signal: 33, security: 'WPA2 802.1X' },
  { ssid: 'TP-Link_8842', signal: 22, security: 'WPA2' },
];

/** Build raw nmcli-style terse output so mock mode exercises the real parser. */
function mockScanOutput() {
  const escape = (value) => value.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
  return MOCK_NETWORKS.map((net) => {
    const jitter = Math.round((Math.random() - 0.5) * 10);
    const signal = Math.max(1, Math.min(100, net.signal + jitter));
    return `${escape(net.ssid)}:${signal}:${net.security}`;
  }).join('\n');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Simulated connection: takes ~5 s, fails when the password is "fail". */
async function mockConnect(ssid, password) {
  await sleep(5000);
  if (password === 'fail') {
    state.mode = 'failed';
    state.ssid = null;
    state.ip = null;
    state.lastError = 'Contraseña incorrecta';
    console.log(`[portal:mock] conexión a "${ssid}" fallida (password === "fail")`);
  } else {
    state.mode = 'connected';
    state.ip = '192.168.1.42';
    state.lastError = null;
    console.log(`[portal:mock] conectado a "${ssid}" (simulado)`);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Scan for nearby WiFi networks. Returns [{ ssid, signal, security }]. */
async function scanNetworks() {
  let raw;
  if (MOCK) {
    await sleep(700); // simulate scan latency
    raw = mockScanOutput();
  } else {
    const { stdout } = await run(
      'nmcli',
      ['-t', '-f', 'SSID,SIGNAL,SECURITY', 'dev', 'wifi', 'list', '--rescan', 'yes'],
      { timeout: 30000 }
    );
    raw = stdout;
  }
  return parseNetworkList(raw);
}

/**
 * Start a connection attempt. Marks the state as "connecting" immediately
 * (so /api/state is consistent with the /api/connect response) and runs the
 * actual nmcli sequence after a short delay so the HTTP response is
 * delivered before the hotspot goes down.
 * Returns false when another attempt is already in progress.
 */
function startConnect(ssid, password) {
  if (state.mode === 'connecting') return false;
  state.mode = 'connecting';
  state.ssid = ssid;
  state.ip = null;
  state.lastError = null;
  console.log(`[portal] iniciando conexión a "${ssid}"…`);

  setTimeout(() => {
    const attempt = MOCK ? mockConnect(ssid, password) : performConnect(ssid, password);
    attempt.catch((err) => {
      state.mode = 'failed';
      state.ssid = null;
      state.ip = null;
      state.lastError = 'No se pudo conectar a la red. Inténtalo de nuevo.';
      console.error('[portal] error inesperado durante la conexión:', err);
    });
  }, CONNECT_DELAY_MS);
  return true;
}

/** Current portal state for GET /api/state. */
function getState() {
  const out = { mode: state.mode };
  if (state.ssid) out.ssid = state.ssid;
  if (state.ip) out.ip = state.ip;
  if (state.lastError) out.lastError = state.lastError;
  return out;
}

/** Device information for GET /api/device. */
function getDevice() {
  let model = 'Raspberry Pi';
  if (MOCK) {
    model = 'Raspberry Pi 4 Model B Rev 1.4 (simulado)';
  } else {
    try {
      // The device-tree model string is NUL-terminated.
      const raw = fs.readFileSync('/proc/device-tree/model', 'utf8');
      const cleaned = raw.replace(/\0/g, '').trim();
      if (cleaned) model = cleaned;
    } catch (err) {
      // not a Raspberry Pi (or file unreadable): keep the fallback
    }
  }
  // mDNS (avahi) advertises the short hostname, so strip any domain part
  // before callers append ".local".
  const shortHostname = (os.hostname() || '').split('.')[0];
  return {
    hostname: shortHostname || 'homeflix',
    version: pkgVersion,
    model,
  };
}

module.exports = {
  MOCK,
  scanNetworks,
  startConnect,
  getState,
  getDevice,
  // exported for completeness / potential reuse
  splitTerse,
  parseNetworkList,
};
