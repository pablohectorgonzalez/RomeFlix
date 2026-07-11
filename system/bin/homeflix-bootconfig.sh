#!/bin/bash
# homeflix-bootconfig.sh - Apply optional headless preconfiguration.
#
# Reads /boot/firmware/homeflix-setup.txt (KEY=VALUE lines, tolerant to CRLF
# line endings, surrounding whitespace and single/double quotes):
#   WIFI_SSID=MyNetwork
#   WIFI_PASSWORD=secret        (optional: empty/absent = open network)
#   HOSTNAME=myflix             (optional)
#
# Creates an autoconnect NetworkManager WiFi profile, applies the hostname
# (hostnamectl + /etc/hosts) and renames the file to .applied so it only runs
# once. If the WiFi data is invalid (bad PSK length, nmcli rejects it) the file
# is renamed to .invalid instead, so a broken file is never retried on every
# boot. Exits 0 silently when the file does not exist.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

SETUP_FILE="${HOMEFLIX_SETUP_FILE:-/boot/firmware/homeflix-setup.txt}"
CON_NAME="homeflix-wifi"
WIFI_IF="${HOMEFLIX_WIFI_IF:-wlan0}"
NM_WAIT_SECONDS=30

[ -f "$SETUP_FILE" ] || exit 0

log() { echo "homeflix-bootconfig: $*"; }

# Rename the setup file so an unrecoverable error is not retried on every boot.
invalidate_setup_file() {
    mv -f "$SETUP_FILE" "$SETUP_FILE.invalid"
    log "archivo renombrado a $(basename "$SETUP_FILE").invalid (corrígelo y vuelve a llamarlo $(basename "$SETUP_FILE") para reintentar)"
}

# WPA-PSK accepts a passphrase of 8-63 characters or a 64-digit hex raw key.
valid_psk() {
    local psk="$1"
    local len=${#psk}
    if [ "$len" -ge 8 ] && [ "$len" -le 63 ]; then
        return 0
    fi
    if [ "$len" -eq 64 ] && [[ "$psk" =~ ^[0-9a-fA-F]{64}$ ]]; then
        return 0
    fi
    return 1
}

# Strip leading/trailing whitespace.
trim() {
    local s="$1"
    s="${s#"${s%%[![:space:]]*}"}"
    s="${s%"${s##*[![:space:]]}"}"
    printf '%s' "$s"
}

# Strip one pair of matching surrounding quotes, if present.
unquote() {
    local s="$1"
    if [ ${#s} -ge 2 ]; then
        case "$s" in
            \"*\") s="${s:1:${#s}-2}" ;;
            \'*\') s="${s:1:${#s}-2}" ;;
        esac
    fi
    printf '%s' "$s"
}

WIFI_SSID=""
WIFI_PASSWORD=""
NEW_HOSTNAME=""

# Parse KEY=VALUE lines; ignore blank lines and comments; tolerate CRLF.
while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    line="$(trim "$line")"
    case "$line" in
        ''|\#*) continue ;;
        *=*) ;;
        *) continue ;;
    esac
    key="$(trim "${line%%=*}")"
    value="$(unquote "$(trim "${line#*=}")")"
    case "$key" in
        WIFI_SSID)     WIFI_SSID="$value" ;;
        WIFI_PASSWORD) WIFI_PASSWORD="$value" ;;
        HOSTNAME)      NEW_HOSTNAME="$value" ;;
    esac
done < "$SETUP_FILE"

log "aplicando preconfiguración de $SETUP_FILE"

# --- Hostname ---------------------------------------------------------------
if [ -n "$NEW_HOSTNAME" ]; then
    # Sanitize to a valid DNS label: lowercase [a-z0-9-], max 63 chars,
    # no leading/trailing hyphens.
    clean="$(printf '%s' "$NEW_HOSTNAME" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')"
    clean="$(printf '%s' "$clean" | sed -e 's/^-*//' -e 's/-*$//' | cut -c1-63)"
    if [ -n "$clean" ]; then
        log "estableciendo hostname '$clean'"
        if hostnamectl set-hostname "$clean" 2>/dev/null || hostname "$clean"; then
            if grep -q '^127\.0\.1\.1' /etc/hosts; then
                sed -i "s/^127\.0\.1\.1.*/127.0.1.1\t$clean/" /etc/hosts
            else
                printf '127.0.1.1\t%s\n' "$clean" >> /etc/hosts
            fi
        else
            log "aviso: no se pudo cambiar el hostname"
        fi
    else
        log "aviso: HOSTNAME '$NEW_HOSTNAME' no es válido, ignorado"
    fi
fi

# --- WiFi -------------------------------------------------------------------
if [ -n "$WIFI_SSID" ]; then
    # Validate the PSK before touching nmcli: a bad value would fail on every
    # boot forever, so mark the file .invalid instead of retrying.
    if [ -n "$WIFI_PASSWORD" ] && ! valid_psk "$WIFI_PASSWORD"; then
        log "error: WIFI_PASSWORD no es válida para WPA (debe tener entre 8 y 63 caracteres, o ser una clave de 64 dígitos hexadecimales)"
        invalidate_setup_file
        exit 1
    fi

    # nmcli needs NetworkManager up; wait a bounded amount of time.
    nm_ready=false
    for _ in $(seq 1 "$NM_WAIT_SECONDS"); do
        if nmcli general status >/dev/null 2>&1; then
            nm_ready=true
            break
        fi
        sleep 1
    done
    if [ "$nm_ready" != "true" ]; then
        # Keep the file so the next boot retries.
        log "error: NetworkManager no responde; se reintentará en el próximo arranque"
        exit 1
    fi

    nmcli radio wifi on >/dev/null 2>&1 || true

    # Replace any previous profile created by this script.
    if nmcli -t -f NAME connection show 2>/dev/null | grep -Fxq "$CON_NAME"; then
        nmcli connection delete "$CON_NAME" >/dev/null 2>&1 || true
    fi

    log "creando conexión WiFi para '$WIFI_SSID'"
    add_ok=true
    if [ -n "$WIFI_PASSWORD" ]; then
        nmcli connection add type wifi ifname "$WIFI_IF" con-name "$CON_NAME" \
            autoconnect yes connection.autoconnect-priority 10 \
            ssid "$WIFI_SSID" \
            802-11-wireless-security.key-mgmt wpa-psk \
            802-11-wireless-security.psk "$WIFI_PASSWORD" || add_ok=false
    else
        nmcli connection add type wifi ifname "$WIFI_IF" con-name "$CON_NAME" \
            autoconnect yes connection.autoconnect-priority 10 \
            ssid "$WIFI_SSID" || add_ok=false
    fi
    if [ "$add_ok" != "true" ]; then
        # Invalid data (nmcli rejected it): do not retry the same file forever.
        log "error: nmcli no pudo crear la conexión para '$WIFI_SSID' (datos no válidos)"
        invalidate_setup_file
        exit 1
    fi

    # Best effort: try to connect now; autoconnect will retry anyway.
    if ! nmcli connection up "$CON_NAME" >/dev/null 2>&1; then
        log "aún sin conexión a '$WIFI_SSID' (se reintentará automáticamente)"
    fi
fi

mv -f "$SETUP_FILE" "$SETUP_FILE.applied"
log "preconfiguración aplicada; archivo renombrado a $(basename "$SETUP_FILE").applied"
