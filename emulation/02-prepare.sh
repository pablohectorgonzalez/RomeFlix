#!/usr/bin/env bash
# Prepara la tarjeta SD virtual a partir de la imagen base (o de una imagen RomeFlix ya
# construida) SIN root: extrae kernel/DTB con mtools e inyecta la configuración de primer
# arranque (usuario admin + ssh) en la partición de arranque FAT.
#
# Uso:
#   ./02-prepare.sh                      # usa la imagen base oficial (modo stock)
#   ./02-prepare.sh ../romeflix-1.0.0.img.xz   # usa una imagen generada por image/build.sh
set -euo pipefail
source "$(dirname "$0")/env.sh"
require parted mcopy openssl xz
export MTOOLS_SKIP_CHECK=1

SRC="${1:-$BASE_IMG}"
MODE=stock
[ "$SRC" = "$BASE_IMG" ] || MODE=romeflix

[ -f "$SRC" ] || die "no existe $SRC — ejecuta primero ./01-fetch-base.sh (o pasa la ruta de una imagen)"
mkdir -p "$WORK_DIR"

msg "Modo: $MODE — origen: $(basename "$SRC")"
case "$SRC" in
  *.xz) msg "Descomprimiendo a $SD_IMG…"; xz -dc "$SRC" > "$SD_IMG" ;;
  *)    msg "Copiando a $SD_IMG…"; cp --sparse=always "$SRC" "$SD_IMG" ;;
esac

# La máquina raspi3b de QEMU exige que la SD tenga tamaño potencia de 2.
msg "Rellenando la SD virtual hasta $SD_SIZE (sparse)…"
truncate -s "$SD_SIZE" "$SD_IMG"

BOOT_OFF="$(part_offset "$SD_IMG" 1)"
[ -n "$BOOT_OFF" ] || die "no pude leer la tabla de particiones de $SD_IMG"
BOOT="$SD_IMG@@$BOOT_OFF"

msg "Extrayendo kernel8.img y DTB de la partición de arranque…"
mcopy -o -n -i "$BOOT" ::kernel8.img "$KERNEL"
mcopy -o -n -i "$BOOT" ::bcm2710-rpi-3-b.dtb "$DTB"

if [ "$MODE" = stock ]; then
  msg "Inyectando userconf.txt (usuario '$GUEST_USER', contraseña '$GUEST_PASS') y bandera ssh…"
  HASH="$(openssl passwd -6 "$GUEST_PASS")"
  printf '%s:%s\n' "$GUEST_USER" "$HASH" > "$WORK_DIR/userconf.txt"
  : > "$WORK_DIR/ssh"
  mcopy -o -i "$BOOT" "$WORK_DIR/userconf.txt" ::userconf.txt
  mcopy -o -i "$BOOT" "$WORK_DIR/ssh" ::ssh
else
  msg "Imagen RomeFlix: conserva su propio userconf.txt y ssh ya habilitado."
fi

rm -f "$RESIZED_FLAG"
msg "SD virtual lista: $SD_IMG"
msg "Siguiente paso: ./03-make-usb.sh && ./04-run.sh"
