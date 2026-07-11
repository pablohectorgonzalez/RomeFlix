#!/usr/bin/env bash
# Verifica los prerrequisitos del banco de emulación y dice exactamente qué instalar.
set -euo pipefail
source "$(dirname "$0")/env.sh"

ok=1
check() { # check <cmd> <paquete fedora> <paquete debian/ubuntu>
  if command -v "$1" >/dev/null 2>&1; then
    msg "OK  $1"
  else
    printf '\033[1;33m[emu] FALTA %s\033[0m  (Fedora: %s | Debian/Ubuntu: %s)\n' "$1" "$2" "$3"
    ok=0
  fi
}

check qemu-system-aarch64 qemu-system-aarch64 qemu-system-arm
check mformat             mtools              mtools
check mcopy               mtools              mtools
check parted              parted              parted
check curl                curl                curl
check xz                  xz                  xz-utils
check openssl             openssl             openssl
check sshpass             sshpass             sshpass
check python3             python3             python3

echo
if [ "$ok" = 1 ]; then
  msg "Todo listo. Orden de ejecución:"
  msg "  ./01-fetch-base.sh && ./02-prepare.sh && ./03-make-usb.sh && ./04-run.sh"
else
  msg "En Fedora normalmente basta con:"
  msg "  sudo dnf install -y qemu-system-aarch64 mtools sshpass"
  msg "(qemu-user-static-aarch64 solo hace falta para image/build.sh, no para emular)"
  exit 1
fi
