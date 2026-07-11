#!/usr/bin/env bash
# Arranca la Raspberry Pi emulada (QEMU raspi3b, kernel real de la imagen).
#
# Uso: ./04-run.sh [--headless] [--no-net] [--no-usb]
#   --headless : consola serie a work/console.log en vez de la terminal (para automatizar)
#   --no-net   : sin adaptador de red (para probar la ruta de hotspot/primer arranque)
#   --no-usb   : sin el disco USB virtual de medios
#
# Primer arranque: se ejecuta automáticamente el init_resize de RPi OS para expandir la
# raíz a los 4 GiB de la SD virtual (QEMU termina solo y el script relanza el arranque normal).
# Nota: con -no-reboot, cualquier "reboot" dentro del huésped TERMINA QEMU; relanza este script.
#
# Accesos con la máquina encendida:
#   SSH:  ssh -p 2222 admin@localhost   (contraseña: homeflix)
#   Web:  http://localhost:8080         (HomeFlix o portal, puerto 80 del huésped)
set -euo pipefail
source "$(dirname "$0")/env.sh"
require qemu-system-aarch64

HEADLESS=0; WITH_NET=1; WITH_USB=1
for a in "$@"; do case "$a" in
  --headless) HEADLESS=1 ;;
  --no-net)   WITH_NET=0 ;;
  --no-usb)   WITH_USB=0 ;;
  *) die "opción desconocida: $a" ;;
esac; done

[ -f "$SD_IMG" ] || die "no existe $SD_IMG — ejecuta ./02-prepare.sh"
[ -f "$KERNEL" ] && [ -f "$DTB" ] || die "faltan kernel/DTB — ejecuta ./02-prepare.sh"

base_args=(
  -machine raspi3b -cpu cortex-a72 -smp 4 -m 1G
  -kernel "$KERNEL" -dtb "$DTB"
  -drive "if=sd,format=raw,file=$SD_IMG"
  -no-reboot
)

usb_args=()
if [ "$WITH_NET" = 1 ] || [ "$WITH_USB" = 1 ]; then
  usb_args+=(-device usb-hub)   # el bus OTG dwc2 tiene un solo puerto: colgamos un hub
fi
if [ "$WITH_NET" = 1 ]; then
  usb_args+=(-device usb-net,netdev=net0
             -netdev "user,id=net0,hostfwd=tcp::${SSH_PORT}-:22,hostfwd=tcp::${HTTP_PORT}-:80")
fi
if [ "$WITH_USB" = 1 ]; then
  [ -f "$USB_IMG" ] || die "no existe $USB_IMG — ejecuta ./03-make-usb.sh (o usa --no-usb)"
  usb_args+=(-drive "if=none,id=usbstick,format=raw,file=$USB_IMG"
             -device usb-storage,drive=usbstick)
fi

display_args=(-nographic)
if [ "$HEADLESS" = 1 ]; then
  display_args=(-display none -monitor none -serial "file:$WORK_DIR/console.log")
fi

APPEND_COMMON="rw console=ttyAMA0,115200 root=/dev/mmcblk0p2 rootdelay=1 fsck.repair=yes"

# Nota: el init_resize de RPi OS no expande la raíz bajo QEMU; 05-install-homeflix.sh
# la agranda en caliente por SSH (sfdisk + resize2fs online) antes de instalar.

msg "Arrancando Raspberry Pi emulada (red=$WITH_NET usb=$WITH_USB headless=$HEADLESS)…"
[ "$HEADLESS" = 1 ] && msg "Consola: tail -f $WORK_DIR/console.log"
exec qemu-system-aarch64 "${base_args[@]}" "${display_args[@]}" "${usb_args[@]}" \
  -append "$APPEND_COMMON"
