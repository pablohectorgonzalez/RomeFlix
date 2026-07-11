#!/usr/bin/env bash
# Crea el "disco USB" virtual (FAT32, etiqueta USB1, con tabla de particiones como un
# pendrive real) con los videos de sample-media/ y un tarball del repo para instalar
# HomeFlix dentro del Pi emulado. Todo sin root, con parted+mtools sobre un archivo.
set -euo pipefail
source "$(dirname "$0")/env.sh"
require parted mformat mcopy tar
export MTOOLS_SKIP_CHECK=1

[ -d "$REPO_DIR/sample-media/USB1" ] || die "no existe $REPO_DIR/sample-media/USB1 con los videos de ejemplo"
mkdir -p "$WORK_DIR"

msg "Creando imagen de $USB_SIZE_MB MB con tabla de particiones msdos…"
rm -f "$USB_IMG"
truncate -s "${USB_SIZE_MB}M" "$USB_IMG"
parted -s "$USB_IMG" mklabel msdos mkpart primary fat32 1MiB 100%

PART_BYTES=$(( USB_SIZE_MB * 1024 * 1024 - USB_PART_OFFSET ))
SECTORS=$(( PART_BYTES / 512 ))
msg "Formateando la partición como FAT32 (etiqueta USB1)…"
mformat -i "$USB_IMG@@$USB_PART_OFFSET" -F -v USB1 -T "$SECTORS" -h 16 -s 63 -c 8 ::

msg "Empaquetando el repo (para instalar HomeFlix dentro del Pi emulado)…"
tar -czf "$WORK_DIR/homeflix-repo.tar.gz" -C "$REPO_DIR" \
  --exclude=emulation --exclude=sample-media --exclude=.git --exclude=.data \
  --exclude='image/work' --exclude='image/cache' \
  server web portal system docs install.sh

msg "Copiando videos de ejemplo y tarball al USB virtual…"
mcopy -s -Q -i "$USB_IMG@@$USB_PART_OFFSET" "$REPO_DIR/sample-media/USB1"/* ::
mcopy -Q -i "$USB_IMG@@$USB_PART_OFFSET" "$WORK_DIR/homeflix-repo.tar.gz" ::

msg "USB virtual listo: $USB_IMG"
mdir -i "$USB_IMG@@$USB_PART_OFFSET" ::
