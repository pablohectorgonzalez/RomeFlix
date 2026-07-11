#!/usr/bin/env bash
# Instala HomeFlix DENTRO del Pi emulado (igual que lo haría un usuario sobre RPi OS):
# espera al SSH del huésped, monta el USB virtual, extrae el repo y ejecuta install.sh.
# Requiere que ./04-run.sh esté corriendo en otra terminal (o en segundo plano con --headless).
#
# Nota de paciencia: bajo emulación TCG el "apt-get install" de nodejs/ffmpeg puede tardar
# 15-40 minutos. La instalación real en una Raspberry es mucho más rápida.
set -euo pipefail
source "$(dirname "$0")/env.sh"
require sshpass ssh

msg "Esperando SSH del huésped en localhost:$SSH_PORT (primer arranque: puede tardar varios minutos)…"
for i in $(seq 1 120); do
  if guest_ssh true 2>/dev/null; then break; fi
  [ "$i" = 120 ] && die "el huésped no respondió por SSH tras 20 min — revisa la consola de QEMU"
  sleep 10
done
msg "SSH arriba. Versión del huésped:"
guest_ssh 'uname -a && cat /etc/os-release | head -2'

msg "Asegurando que la raíz ocupa toda la SD virtual (init_resize no funciona bajo QEMU)…"
guest_ssh 'AVAIL=$(df --output=avail -B1M / | tail -1)
if [ "$AVAIL" -lt 1024 ]; then
  echo ", +" | sudo sfdisk -N 2 --no-reread --force /dev/mmcblk0 || true
  sudo partx -u /dev/mmcblk0 || true
  sudo resize2fs /dev/mmcblk0p2
fi
df -h /'

msg "Montando USB virtual y extrayendo el repo dentro del huésped…"
guest_ssh 'sudo mkdir -p /mnt/usb && sudo mount /dev/sda1 /mnt/usb 2>/dev/null || true
           ls /mnt/usb/ | head
           mkdir -p ~/homeflix
           tar -xzf /mnt/usb/homeflix-repo.tar.gz -C ~/homeflix
           sudo umount /mnt/usb'

msg "Ejecutando install.sh dentro del huésped (esto es LO LENTO bajo emulación)…"
guest_ssh 'cd ~/homeflix && sudo ./install.sh --set-hostname' || die "install.sh falló — revisa la salida anterior"

msg "Arrancando el dispatcher de modo (sin reiniciar)…"
guest_ssh 'sudo systemctl restart homeflix-mode.service; sleep 5
           systemctl is-active homeflix.service homeflix-portal.service 2>/dev/null || true
           echo "--- estado ---"
           systemctl --no-pager status homeflix-mode.service homeflix.service 2>/dev/null | head -30 || true'

msg "Instalación completa. Ejecuta ./06-test.sh para validar la API, o abre http://localhost:$HTTP_PORT"
