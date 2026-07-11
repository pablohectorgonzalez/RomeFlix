#!/bin/bash
# romeflix-mode.sh - Boot dispatcher for RomeFlix.
#
# Decides between:
#   - normal mode: start romeflix.service (media server), when the Pi has an
#     ethernet link with carrier or at least one saved WiFi connection
#     (other than the setup hotspot), or
#   - setup mode: bring the "RomeFlix-Setup" hotspot up and start the captive
#     configuration portal (romeflix-portal.service).
#
# Invoked at boot by romeflix-mode.service (oneshot, root).
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOTSPOT_NAME="romeflix-hotspot"
NM_WAIT_SECONDS=30

log() { echo "romeflix-mode: $*"; }

# True when any physical non-wireless interface reports link carrier.
has_ethernet_carrier() {
    local dev name carrier
    for dev in /sys/class/net/*; do
        [ -e "$dev" ] || continue
        name="$(basename "$dev")"
        [ "$name" = "lo" ] && continue
        [ -d "$dev/wireless" ] && continue
        [ -e "$dev/device" ] || continue   # skip virtual interfaces
        carrier="$(cat "$dev/carrier" 2>/dev/null || echo 0)"
        if [ "$carrier" = "1" ]; then
            return 0
        fi
    done
    # Fallback: ask NetworkManager for a connected ethernet device.
    if nmcli -t -f TYPE,STATE device status 2>/dev/null | grep -q '^ethernet:connected'; then
        return 0
    fi
    return 1
}

# True when NetworkManager has at least one saved WiFi profile that is not
# the setup hotspot itself.
has_saved_wifi() {
    local type name
    while IFS=: read -r type name; do
        [ "$type" = "802-11-wireless" ] || continue
        [ "$name" = "$HOTSPOT_NAME" ] && continue
        return 0
    done < <(nmcli -t -f TYPE,NAME connection show 2>/dev/null)
    return 1
}

start_normal() {
    log "modo normal: arrancando romeflix.service"
    systemctl start romeflix.service
}

start_setup() {
    log "modo setup: levantando hotspot y portal de configuración"
    if ! "$SCRIPT_DIR/romeflix-hotspot.sh" up; then
        log "aviso: no se pudo levantar el hotspot (¿sin interfaz WiFi?)"
    fi
    systemctl start romeflix-portal.service
}

# 1. Apply optional headless preconfiguration from /boot/firmware.
if [ -x "$SCRIPT_DIR/romeflix-bootconfig.sh" ]; then
    if ! "$SCRIPT_DIR/romeflix-bootconfig.sh"; then
        log "aviso: romeflix-bootconfig.sh terminó con error (continuando)"
    fi
fi

# 2. Wait for NetworkManager (max 30 s).
nm_ready=false
for _ in $(seq 1 "$NM_WAIT_SECONDS"); do
    if nmcli general status >/dev/null 2>&1; then
        nm_ready=true
        break
    fi
    sleep 1
done

if [ "$nm_ready" != "true" ]; then
    log "NetworkManager no responde tras ${NM_WAIT_SECONDS}s; arrancando en modo normal"
    start_normal
    exit 0
fi

# 3. Decide the mode.
if has_ethernet_carrier; then
    log "detectado enlace ethernet con carrier"
    start_normal
elif has_saved_wifi; then
    log "existe una conexión WiFi guardada"
    start_normal
else
    log "sin red configurada"
    start_setup
fi
