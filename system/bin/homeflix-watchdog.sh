#!/bin/bash
# homeflix-watchdog.sh - Connectivity watchdog (runs every 2 min via timer).
#
# When the Pi has no connectivity (nmcli reports none/limited), no ethernet
# carrier and there is a saved WiFi profile that is NOT currently connected
# (e.g. the router changed or the Pi was moved to another house), it counts
# a strike in /run/homeflix-watchdog.count. After 3 consecutive strikes it
# falls back to setup mode: stop homeflix.service, bring the hotspot up and
# start the configuration portal. Any healthy check resets the counter.
# It never acts while the portal is already running.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COUNT_FILE="/run/homeflix-watchdog.count"
THRESHOLD=3
HOTSPOT_NAME="homeflix-hotspot"

log() { echo "homeflix-watchdog: $*"; }

reset_counter() { rm -f "$COUNT_FILE"; }

# Never act while the setup portal is already active.
if systemctl is-active --quiet homeflix-portal.service; then
    reset_counter
    exit 0
fi

# True when any physical non-wireless interface reports link carrier.
has_ethernet_carrier() {
    local dev name carrier
    for dev in /sys/class/net/*; do
        [ -e "$dev" ] || continue
        name="$(basename "$dev")"
        [ "$name" = "lo" ] && continue
        [ -d "$dev/wireless" ] && continue
        [ -e "$dev/device" ] || continue
        carrier="$(cat "$dev/carrier" 2>/dev/null || echo 0)"
        if [ "$carrier" = "1" ]; then
            return 0
        fi
    done
    if nmcli -t -f TYPE,STATE device status 2>/dev/null | grep -q '^ethernet:connected'; then
        return 0
    fi
    return 1
}

# True when a WiFi profile other than the hotspot exists (saved network).
has_saved_wifi() {
    local type name
    while IFS=: read -r type name; do
        [ "$type" = "802-11-wireless" ] || continue
        [ "$name" = "$HOTSPOT_NAME" ] && continue
        return 0
    done < <(nmcli -t -f TYPE,NAME connection show 2>/dev/null)
    return 1
}

# True when a WiFi connection other than the hotspot is currently active.
has_active_wifi() {
    local type name
    while IFS=: read -r type name; do
        [ "$type" = "802-11-wireless" ] || continue
        [ "$name" = "$HOTSPOT_NAME" ] && continue
        return 0
    done < <(nmcli -t -f TYPE,NAME connection show --active 2>/dev/null)
    return 1
}

connectivity="$(nmcli networking connectivity check 2>/dev/null || echo unknown)"

degraded=false
case "$connectivity" in
    none|limited)
        if ! has_ethernet_carrier && has_saved_wifi && ! has_active_wifi; then
            degraded=true
        fi
        ;;
esac

if [ "$degraded" != "true" ]; then
    reset_counter
    exit 0
fi

count=0
if [ -f "$COUNT_FILE" ]; then
    count="$(cat "$COUNT_FILE" 2>/dev/null || echo 0)"
    [[ "$count" =~ ^[0-9]+$ ]] || count=0
fi
count=$((count + 1))

if [ "$count" -lt "$THRESHOLD" ]; then
    echo "$count" > "$COUNT_FILE"
    log "sin conectividad ($connectivity), intento $count/$THRESHOLD"
    exit 0
fi

log "sin conectividad tras $THRESHOLD comprobaciones; volviendo a modo hotspot"
reset_counter
systemctl stop homeflix.service 2>/dev/null || true
"$SCRIPT_DIR/homeflix-hotspot.sh" up
systemctl start homeflix-portal.service
