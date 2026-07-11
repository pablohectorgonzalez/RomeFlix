#!/usr/bin/env bash
# Descarga (con caché) y verifica la imagen oficial de Raspberry Pi OS Lite arm64.
set -euo pipefail
source "$(dirname "$0")/env.sh"
require curl xz sha256sum

mkdir -p "$CACHE_DIR"

if [ -f "$BASE_IMG" ]; then
  msg "Imagen base ya descomprimida: $BASE_IMG"
  exit 0
fi

if [ ! -f "$BASE_XZ" ]; then
  msg "Descargando $(basename "$BASE_XZ") (~450 MB)…"
  curl -fL --progress-bar -o "$BASE_XZ.part" "$BASE_URL"
  mv "$BASE_XZ.part" "$BASE_XZ"
fi

msg "Verificando SHA256…"
echo "$BASE_SHA256  $BASE_XZ" | sha256sum -c - >/dev/null \
  || die "SHA256 no coincide para $BASE_XZ — descarga corrupta o URL/SHA desactualizados (puedes fijar RPI_OS_URL y RPI_OS_SHA256 en el entorno)"

msg "Descomprimiendo (se conserva el .xz en caché)…"
xz -dk -T0 "$BASE_XZ"
msg "Listo: $BASE_IMG"
