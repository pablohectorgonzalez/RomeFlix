#!/bin/bash
# install.sh - HomeFlix installer for an existing Raspberry Pi OS system.
#
# Installs HomeFlix (media server + WiFi setup portal + system integration)
# on Raspberry Pi OS Lite (Bookworm) with NetworkManager. Idempotent: it can
# be re-run safely to update an existing installation.
#
# Usage:
#   sudo ./install.sh                  instala o actualiza HomeFlix
#   sudo ./install.sh --set-hostname   además cambia el hostname a "homeflix"
#   sudo ./install.sh --uninstall      desinstala (conserva /var/lib/homeflix)
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export DEBIAN_FRONTEND=noninteractive

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="/opt/homeflix"
CONFIG_DIR="/etc/homeflix"
DATA_DIR="/var/lib/homeflix"
MEDIA_DIR="/media/homeflix"
SERVICE_USER="homeflix"

APT_PACKAGES=(nodejs npm ffmpeg dnsmasq-base avahi-daemon exfatprogs ntfs-3g rsync)
SYSTEMD_UNITS=(
    homeflix.service
    homeflix-mesh.service
    homeflix-portal.service
    homeflix-mode.service
    homeflix-watchdog.service
    homeflix-watchdog.timer
    homeflix-usbmount@.service
)

info() { echo -e "\033[1;36m[HomeFlix]\033[0m $*"; }
ok()   { echo    "           $*"; }
err()  { echo -e "\033[1;31m[HomeFlix] ERROR:\033[0m $*" >&2; }
die()  { err "$*"; exit 1; }

usage() {
    cat <<EOF
Instalador de HomeFlix para Raspberry Pi OS (Bookworm) con NetworkManager.

Uso: sudo ./install.sh [opciones]

Opciones:
  --set-hostname   Cambia el hostname del equipo a "homeflix"
                   (necesario para que http://homeflix.local funcione).
  --uninstall      Desinstala HomeFlix. Conserva los datos de la biblioteca
                   en $DATA_DIR y los paquetes apt instalados.
  -h, --help       Muestra esta ayuda.
EOF
}

SET_HOSTNAME=false
UNINSTALL=false
for arg in "$@"; do
    case "$arg" in
        --set-hostname) SET_HOSTNAME=true ;;
        --uninstall)    UNINSTALL=true ;;
        -h|--help)      usage; exit 0 ;;
        *)              err "Opción desconocida: $arg"; usage; exit 2 ;;
    esac
done

[ "$(id -u)" -eq 0 ] || die "Este script debe ejecutarse como root. Usa: sudo ./install.sh"

# ----------------------------------------------------------------------------
# Uninstall
# ----------------------------------------------------------------------------
do_uninstall() {
    info "Desinstalando HomeFlix..."

    systemctl disable --now homeflix.service homeflix-mesh.service homeflix-portal.service \
        homeflix-mode.service homeflix-watchdog.timer homeflix-watchdog.service \
        >/dev/null 2>&1 || true
    systemctl stop 'homeflix-usbmount@*.service' >/dev/null 2>&1 || true
    ok "Servicios detenidos y deshabilitados"

    # Unmount any leftover USB mounts.
    if [ -d "$MEDIA_DIR" ]; then
        for mp in "$MEDIA_DIR"/*; do
            [ -d "$mp" ] || continue
            umount -l "$mp" 2>/dev/null || true
            rmdir "$mp" 2>/dev/null || true
        done
    fi

    for unit in "${SYSTEMD_UNITS[@]}"; do
        rm -f "/etc/systemd/system/$unit"
    done
    rm -f /etc/udev/rules.d/99-homeflix-usb.rules
    rm -f /etc/avahi/services/homeflix.service
    rm -f /etc/NetworkManager/dnsmasq-shared.d/homeflix-captive.conf
    systemctl daemon-reload
    udevadm control --reload 2>/dev/null || true
    ok "Unidades systemd, reglas udev y configuraciones eliminadas"

    if command -v nmcli >/dev/null 2>&1; then
        nmcli connection delete homeflix-hotspot >/dev/null 2>&1 || true
        ok "Conexión del hotspot eliminada"
    fi

    rm -rf "$INSTALL_DIR"
    rm -rf "$CONFIG_DIR"
    ok "Archivos de $INSTALL_DIR y $CONFIG_DIR eliminados"

    if id -u "$SERVICE_USER" >/dev/null 2>&1; then
        userdel "$SERVICE_USER" 2>/dev/null || true
        ok "Usuario de servicio '$SERVICE_USER' eliminado"
    fi

    echo
    info "HomeFlix desinstalado."
    ok "Se conservan tus datos en $DATA_DIR (bórralos a mano si no los quieres)."
    ok "Los paquetes apt (nodejs, ffmpeg, ...) no se han desinstalado."
    exit 0
}

if [ "$UNINSTALL" = "true" ]; then
    do_uninstall
fi

# ----------------------------------------------------------------------------
# 1/8 - System checks
# ----------------------------------------------------------------------------
info "1/8 - Comprobando el sistema..."

command -v apt-get >/dev/null 2>&1 || \
    die "No se encontró apt-get. HomeFlix requiere Raspberry Pi OS / Debian."

command -v nmcli >/dev/null 2>&1 || \
    die "No se encontró NetworkManager (nmcli). HomeFlix requiere Raspberry Pi OS Bookworm con NetworkManager."

if ! systemctl is-active --quiet NetworkManager 2>/dev/null && \
   ! systemctl is-enabled --quiet NetworkManager 2>/dev/null; then
    die "NetworkManager no está activo ni habilitado. Actívalo con: sudo systemctl enable --now NetworkManager"
fi
ok "Sistema compatible (apt + NetworkManager)"

# ----------------------------------------------------------------------------
# 2/8 - Packages
# ----------------------------------------------------------------------------
info "2/8 - Instalando paquetes (apt)... puede tardar unos minutos"
apt-get update -qq
apt-get install -y -qq "${APT_PACKAGES[@]}" >/dev/null
ok "Paquetes instalados: ${APT_PACKAGES[*]}"

node_version="$(node -v 2>/dev/null || echo v0)"
node_major="${node_version#v}"
node_major="${node_major%%.*}"
if [ "${node_major:-0}" -lt 18 ] 2>/dev/null; then
    die "Se necesita Node.js 18 o superior (encontrado: $node_version)."
fi
ok "Node.js $node_version"

# ----------------------------------------------------------------------------
# 3/8 - Service user
# ----------------------------------------------------------------------------
info "3/8 - Creando usuario de servicio '$SERVICE_USER'..."
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
    useradd --system --user-group --home-dir "$DATA_DIR" --no-create-home \
        --shell /usr/sbin/nologin "$SERVICE_USER"
    ok "Usuario creado"
else
    ok "El usuario ya existe"
fi
# video/render give access to the hardware encoder (/dev/video*, /dev/dri).
for grp in video render; do
    if getent group "$grp" >/dev/null 2>&1; then
        usermod -aG "$grp" "$SERVICE_USER"
    fi
done
ok "Grupos de hardware (video, render) asignados"

# ----------------------------------------------------------------------------
# 4/8 - Copy the application to /opt/homeflix
# ----------------------------------------------------------------------------
info "4/8 - Copiando HomeFlix a $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR"
rsync -a --delete \
    --exclude '.git' \
    --exclude '.claude' \
    --exclude 'image/' \
    --exclude 'docs/' \
    --exclude 'sample-media/' \
    --exclude 'emulation/' \
    --exclude '.data/' \
    --exclude 'node_modules' \
    --exclude '*.pid' \
    "$REPO_DIR"/ "$INSTALL_DIR"/
chmod +x "$INSTALL_DIR"/system/bin/*.sh "$INSTALL_DIR"/install.sh 2>/dev/null || true
ok "Código copiado"

# ----------------------------------------------------------------------------
# 5/8 - Node.js dependencies
# ----------------------------------------------------------------------------
info "5/8 - Instalando dependencias Node.js..."
for pkg_dir in server portal share; do
    if [ -f "$INSTALL_DIR/$pkg_dir/package.json" ]; then
        (
            cd "$INSTALL_DIR/$pkg_dir"
            if [ -f package-lock.json ]; then
                npm ci --omit=dev --no-audit --no-fund --loglevel=error >/dev/null 2>&1 || \
                    npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null
            else
                npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null
            fi
        )
        ok "Dependencias de $pkg_dir/ instaladas"
    else
        err "Aviso: no existe $INSTALL_DIR/$pkg_dir/package.json; se omite"
    fi
done

# ----------------------------------------------------------------------------
# 6/8 - Configuration, data directories and system files
# ----------------------------------------------------------------------------
info "6/8 - Instalando configuración y servicios del sistema..."

mkdir -p "$CONFIG_DIR"
if [ ! -f "$CONFIG_DIR/config.json" ]; then
    install -m 0644 "$INSTALL_DIR/system/config/config.json" "$CONFIG_DIR/config.json"
    ok "Configuración instalada en $CONFIG_DIR/config.json"
else
    ok "Se conserva la configuración existente ($CONFIG_DIR/config.json)"
fi

mkdir -p "$DATA_DIR/thumbs" "$DATA_DIR/cache" "$DATA_DIR/mesh"
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"
mkdir -p "$MEDIA_DIR"
ok "Directorios de datos preparados ($DATA_DIR, $MEDIA_DIR)"

for unit in "${SYSTEMD_UNITS[@]}"; do
    install -m 0644 "$INSTALL_DIR/system/systemd/$unit" "/etc/systemd/system/$unit"
done
install -m 0644 "$INSTALL_DIR/system/udev/99-homeflix-usb.rules" \
    /etc/udev/rules.d/99-homeflix-usb.rules
mkdir -p /etc/avahi/services
install -m 0644 "$INSTALL_DIR/system/avahi/homeflix.service" \
    /etc/avahi/services/homeflix.service
mkdir -p /etc/NetworkManager/dnsmasq-shared.d
install -m 0644 "$INSTALL_DIR/system/networkmanager/homeflix-captive.conf" \
    /etc/NetworkManager/dnsmasq-shared.d/homeflix-captive.conf
ok "Unidades systemd, regla udev, anuncio mDNS y DNS del portal instalados"

# ----------------------------------------------------------------------------
# 7/8 - Enable services
# ----------------------------------------------------------------------------
info "7/8 - Activando servicios..."
systemctl daemon-reload
systemctl enable homeflix-mode.service homeflix-watchdog.timer >/dev/null 2>&1
systemctl enable homeflix-mesh.service >/dev/null 2>&1
systemctl enable avahi-daemon >/dev/null 2>&1 || true
udevadm control --reload
# Replay "add" events for block devices so USB disks that are already plugged
# in get mounted now (the rule is idempotent; the mount script skips the root
# disk and anything already mounted).
udevadm trigger --subsystem-match=block --action=add 2>/dev/null || true
udevadm settle --timeout=15 2>/dev/null || true
systemctl start avahi-daemon >/dev/null 2>&1 || true
systemctl start homeflix-watchdog.timer >/dev/null 2>&1 || true
# On updates: restart whichever HomeFlix service is currently running so the
# freshly copied code takes effect (no-op for inactive services).
systemctl try-restart homeflix.service homeflix-portal.service >/dev/null 2>&1 || true
# The mesh companion is a persistent service (independent of normal/setup mode):
# (re)start it so it comes up on a fresh install and picks up new code on update.
systemctl restart homeflix-mesh.service >/dev/null 2>&1 || true
# Run the mode dispatcher now: it starts the server (or the setup hotspot
# if this machine has no network configured).
systemctl restart homeflix-mode.service || true
ok "Servicios habilitados y modo de arranque aplicado"

# ----------------------------------------------------------------------------
# 8/8 - Hostname
# ----------------------------------------------------------------------------
info "8/8 - Nombre del equipo..."
if [ "$SET_HOSTNAME" = "true" ]; then
    hostnamectl set-hostname homeflix
    if grep -q '^127\.0\.1\.1' /etc/hosts; then
        sed -i "s/^127\.0\.1\.1.*/127.0.1.1\thomeflix/" /etc/hosts
    else
        printf '127.0.1.1\thomeflix\n' >> /etc/hosts
    fi
    systemctl restart avahi-daemon >/dev/null 2>&1 || true
    ok "Hostname cambiado a 'homeflix'"
else
    ok "Hostname sin cambios (usa --set-hostname para llamarlo 'homeflix')"
fi

# ----------------------------------------------------------------------------
# Summary
# ----------------------------------------------------------------------------
current_host="$(hostname)"
echo
echo "=============================================================="
info "Instalación completada."
echo
echo "   Aplicación:     $INSTALL_DIR"
echo "   Configuración:  $CONFIG_DIR/config.json"
echo "   Datos:          $DATA_DIR"
echo "   Multimedia:     conecta un disco USB y se montará en $MEDIA_DIR"
echo
if [ "$current_host" = "homeflix" ]; then
    echo "   Abre en tu navegador:  http://homeflix.local"
else
    echo "   Abre en tu navegador:  http://$current_host.local"
    echo "   (ejecuta 'sudo ./install.sh --set-hostname' para usar http://homeflix.local)"
fi
echo
echo "   Si la Pi no tiene red configurada, levantará el punto de acceso"
echo "   WiFi 'HomeFlix-Setup': conéctate a él para configurar tu red."
echo
echo "   Para desinstalar:  sudo ./install.sh --uninstall"
echo "=============================================================="
