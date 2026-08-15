#!/usr/bin/env bash
# Genera web/js/legacy.js: la misma app empaquetada como script CLÁSICO para los
# navegadores de televisores.
#
# El index.html carga los módulos ES (`type="module"`) para navegadores actuales
# y este bundle con `nomodule` para los que no entienden módulos —los ignorarían
# por completo y mostrarían una página en blanco—. esbuild transpila la sintaxis
# a ES2015 (Chrome 49+); polyfills.js cubre las APIs que faltan.
#
# El resultado se versiona, así que solo hay que reejecutarlo al tocar web/js/.
set -euo pipefail
WEB="$(cd "$(dirname "$0")" && pwd)"
REPO="$(dirname "$WEB")"
OUT="$WEB/js/legacy.js"

ESBUILD="$REPO/node_modules/.bin/esbuild"
if [ ! -x "$ESBUILD" ]; then
  echo "esbuild no está instalado. Ejecuta:  npm install --no-save esbuild" >&2
  exit 1
fi

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

"$ESBUILD" "$WEB/js/app.js" \
  --bundle --format=iife --target=es2015 --outfile="$TMP" --log-level=warning

{
  echo "/* RomeFlix legacy bundle - GENERADO por web/build-legacy.sh, no editar. */"
  cat "$WEB/js/polyfills.js"
  cat "$TMP"
} > "$OUT"

echo "legacy.js generado: $(stat -c%s "$OUT") bytes"
