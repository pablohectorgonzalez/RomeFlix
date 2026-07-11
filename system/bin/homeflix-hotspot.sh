#!/bin/bash
# homeflix-hotspot.sh - Bring the HomeFlix setup hotspot up or down.
#
# Usage: homeflix-hotspot.sh up|down
#
# Creates (once) and activates a NetworkManager AP-mode connection:
#   SSID "HomeFlix-Setup", open (no key), band bg channel 6, ipv4.method
#   shared (NetworkManager provides 10.42.0.1/24 + DHCP/DNS via dnsmasq;
#   the captive DNS lives in /etc/NetworkManager/dnsmasq-shared.d/).
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

CON_NAME="homeflix-hotspot"
SSID="HomeFlix-Setup"
WIFI_IF="${HOMEFLIX_WIFI_IF:-wlan0}"

log() { echo "homeflix-hotspot: $*"; }

usage() {
    echo "Uso: $(basename "$0") up|down" >&2
    exit 2
}

connection_exists() {
    nmcli -t -f NAME connection show 2>/dev/null | grep -Fxq "$CON_NAME"
}

connection_active() {
    nmcli -t -f NAME connection show --active 2>/dev/null | grep -Fxq "$CON_NAME"
}

[ $# -eq 1 ] || usage

case "$1" in
    up)
        nmcli radio wifi on >/dev/null 2>&1 || true
        if ! connection_exists; then
            log "creando conexión '$CON_NAME' (SSID: $SSID)"
            nmcli connection add type wifi ifname "$WIFI_IF" con-name "$CON_NAME" \
                autoconnect no ssid "$SSID" \
                802-11-wireless.mode ap \
                802-11-wireless.band bg \
                802-11-wireless.channel 6 \
                ipv4.method shared
        fi
        if connection_active; then
            log "el hotspot ya está activo"
        else
            log "activando hotspot '$SSID'"
            nmcli connection up "$CON_NAME"
        fi
        ;;
    down)
        if connection_active; then
            log "desactivando hotspot"
            nmcli connection down "$CON_NAME"
        else
            log "el hotspot no estaba activo"
        fi
        ;;
    *)
        usage
        ;;
esac
