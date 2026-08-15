#!/usr/bin/env bash
# Levanta RomeFlix NATIVO (servidor de streaming + malla P2P) en esta computadora,
# sin el Pi ni emulador, apuntando a la SSD de medios. Usa el ffmpeg/ffprobe
# ESTÁTICOS de ~/.local/bin porque el `ffmpeg-free` de Fedora está capado (sin H.264).
#
# Uso:  ./run-native.sh
# Web:  http://localhost:8080   ·   Ctrl-C detiene servidor y malla.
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

# Monta el disco de medios por etiqueta si está conectado pero sin montar (udisks,
# sin root). Si el disco está físicamente desconectado esto no puede hacer nada.
if ! mount 2>/dev/null | grep -qi "Nuevo vol"; then
  # El `|| true` es imprescindible: con `set -e`+`pipefail`, si el disco está
  # desconectado el grep sale 1, la tubería falla y el script MORÍA aquí, sin
  # llegar a arrancar el servidor. Sin disco RomeFlix debe arrancar igual (la
  # biblioteca queda marcada "sin conexión" hasta que se reconecte).
  DEV=$(lsblk -rno PATH,LABEL 2>/dev/null | grep -i "Nuevo" | awk '{print $1}' | head -1 || true)
  [ -n "${DEV:-}" ] && udisksctl mount -b "$DEV" >/dev/null 2>&1 || true
fi

# Fuente de medios. Por defecto: la carpeta RomeFlix del disco de 500 GB.
export ROMEFLIX_MEDIA="${ROMEFLIX_MEDIA:-/run/media/$USER/Nuevo vol/RomeFlix}"

# Opcional (ROMEFLIX_ORGANIZE=1): organiza ROMEFLIX_SOURCE (Descargas por defecto)
# en una vista Movies/Shows con enlaces — sin tocar los originales — y sirve eso.
if [ "${ROMEFLIX_ORGANIZE:-0}" = "1" ]; then
  ROMEFLIX_SOURCE="${ROMEFLIX_SOURCE:-$HOME/Downloads}"
  MEDIA_VIEW="$ROMEFLIX_DATA/media"
  python3 "$REPO/organize-media.py" "$ROMEFLIX_SOURCE" "$MEDIA_VIEW" >/dev/null 2>&1 || true
  export ROMEFLIX_MEDIA="$MEDIA_VIEW"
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
