#!/usr/bin/env bash
# Levanta RomeFlix NATIVO (servidor de streaming + malla P2P) en una computadora
# con Linux, sin Raspberry Pi ni emulador.
#
# Uso:  ./run-native.sh
# Web:  http://localhost:8080   ·   Ctrl-C detiene servidor y malla.
#
# Requiere Node >= 18 y ffmpeg/ffprobe con H.264. Si hay unos en ~/.local/bin se
# usan esos primero: el `ffmpeg-free` de Fedora viene sin H.264 y no sirve.
#
# Variables opcionales:
#   ROMEFLIX_PORT        puerto web (8080)
#   ROMEFLIX_DATA        datos: índice, perfiles, miniaturas (~/.local/share/romeflix)
#   ROMEFLIX_SOURCE      carpeta de videos inicial (tu carpeta Videos); luego se
#                        cambia desde la web, en Ajustes → Carpeta de videos
#   ROMEFLIX_DISK_LABEL  etiqueta de un disco externo que montar al arrancar
#   ROMEFLIX_MEDIA       leer esta carpeta tal cual, sin organizarla ni poder
#                        cambiarla desde la web
set -euo pipefail
REPO="$(cd "$(dirname "$0")" && pwd)"

# ffmpeg/ffprobe completos primero en el PATH.
export PATH="$HOME/.local/bin:$PATH"

# Configuración del servidor (sobrescribible por entorno).
export ROMEFLIX_PORT="${ROMEFLIX_PORT:-8080}"
export ROMEFLIX_DATA="${ROMEFLIX_DATA:-$HOME/.local/share/romeflix}"
mkdir -p "$ROMEFLIX_DATA"

# Config del servidor (metadatos/carátulas). Si existe, se usa; el env la sobreescribe.
[ -f "$ROMEFLIX_DATA/config.json" ] && export ROMEFLIX_CONFIG="${ROMEFLIX_CONFIG:-$ROMEFLIX_DATA/config.json}"

# Dependencias de Node: se instalan la primera vez.
for part in server share; do
  if [ ! -d "$REPO/$part/node_modules" ]; then
    echo "Instalando dependencias de $part/…"
    (cd "$REPO/$part" && npm ci --no-audit --no-fund)
  fi
done

# Monta un disco externo por su etiqueta si está conectado pero sin montar (udisks,
# sin root). Nunca es fatal: sin el disco RomeFlix arranca igual y sus títulos
# quedan "sin conexión" hasta que se conecte.
if [ -n "${ROMEFLIX_DISK_LABEL:-}" ]; then
  DEV=$(lsblk -no PATH,LABEL,MOUNTPOINT -P 2>/dev/null \
    | grep -F "LABEL=\"$ROMEFLIX_DISK_LABEL\"" | grep -F 'MOUNTPOINT=""' \
    | sed -E 's/^PATH="([^"]*)".*/\1/' | head -1 || true)
  [ -n "${DEV:-}" ] && udisksctl mount -b "$DEV" >/dev/null 2>&1 || true
fi

# Carpeta de videos. Por defecto el servidor arma una vista Películas/Series con
# enlaces —sin tocar los originales— a partir de ROMEFLIX_SOURCE. La sincroniza al
# arrancar y en cada "Volver a escanear", y la carpeta se puede cambiar desde la web
# (Ajustes → Carpeta de videos); esta es solo la inicial.
if [ -z "${ROMEFLIX_MEDIA:-}" ] || [ "${ROMEFLIX_ORGANIZE:-0}" = "1" ]; then
  VIDEOS="$(xdg-user-dir VIDEOS 2>/dev/null || true)"
  # Sin carpeta de videos configurada, xdg-user-dir responde la carpeta personal.
  if [ -z "$VIDEOS" ] || [ "${VIDEOS%/}" = "${HOME%/}" ]; then VIDEOS="$HOME/Videos"; fi
  export ROMEFLIX_ORGANIZE=1
  export ROMEFLIX_SOURCE="${ROMEFLIX_SOURCE:-$VIDEOS}"
  export ROMEFLIX_MEDIA="$ROMEFLIX_DATA/media"
fi

# --- Malla P2P (share/) en 127.0.0.1:8100 ---------------------------------------
# El servidor la proxea en /api/mesh/*. Se levanta aquí si no está ya escuchando.
export ROMEFLIX_MESH_ENABLED=1
if ! ss -tlnH 2>/dev/null | grep -q '127.0.0.1:8100'; then
  ROMEFLIX_MESH_DATA="$ROMEFLIX_DATA/mesh" \
  ROMEFLIX_MESH_LIBRARY="$ROMEFLIX_DATA/library.json" \
  ROMEFLIX_MESH_PORT=8100 \
  ROMEFLIX_MESH_HOST=127.0.0.1 \
    node "$REPO/share/src/index.js" >"$ROMEFLIX_DATA/mesh.log" 2>&1 &
  trap 'kill %1 2>/dev/null || true' EXIT INT TERM
fi

# --- Servidor RomeFlix en :$ROMEFLIX_PORT (primer plano) ------------------------
cd "$REPO/server"
node src/index.js
