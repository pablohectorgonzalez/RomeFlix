#!/usr/bin/env bash
# SE EJECUTA DENTRO DEL PI EMULADO (cópialo por ssh o desde el USB virtual).
# QEMU no emula hardware WiFi, pero si el kernel de RPi OS trae el módulo mac80211_hwsim
# podemos crear DOS radios WiFi virtuales: RomeFlix levanta su hotspot en wlan0 y nosotros
# nos conectamos desde wlan1 como si fuéramos el teléfono del usuario, validando el flujo
# completo de primer arranque: hotspot → portal cautivo → escaneo de redes.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "ejecútame con sudo"; exit 1; }

echo "[1/5] Cargando radios WiFi virtuales (mac80211_hwsim)…"
if ! modprobe mac80211_hwsim radios=2 2>/dev/null; then
  echo "El kernel de esta imagen no incluye mac80211_hwsim: no se puede emular WiFi."
  echo "El flujo de hotspot solo puede probarse en hardware real (o valida aquí que"
  echo "romeflix-mode.sh degrada con elegancia sin interfaz wlan)."
  exit 2
fi
sleep 2; nmcli device status | grep -E "wlan|wifi" || true

echo "[2/5] Re-ejecutando el dispatcher de modo (sin ethernet contaría como primer arranque)…"
systemctl stop romeflix.service 2>/dev/null || true
/opt/romeflix/system/../system/bin/romeflix-hotspot.sh up 2>/dev/null \
  || /opt/romeflix/system/bin/romeflix-hotspot.sh up
systemctl start romeflix-portal.service
sleep 5

echo "[3/5] Comprobando hotspot en wlan0…"
nmcli -t -f NAME,DEVICE connection show --active | grep -q "romeflix-hotspot" \
  && echo "  hotspot activo" || { echo "  hotspot NO activo"; exit 1; }

echo "[4/5] Conectando desde wlan1 a RomeFlix-Setup (como lo haría el teléfono)…"
nmcli device wifi rescan ifname wlan1 || true; sleep 3
nmcli device wifi connect "RomeFlix-Setup" ifname wlan1
IP=$(nmcli -t -f IP4.ADDRESS device show wlan1 | head -1 | cut -d: -f2 | cut -d/ -f1)
echo "  wlan1 con IP $IP"

echo "[5/5] Probando el portal cautivo desde el 'teléfono'…"
curl -fsS -m 10 http://10.42.0.1/api/device && echo
curl -fsS -m 20 http://10.42.0.1/api/networks && echo
curl -fsS -o /dev/null -w "  captive redirect: %{http_code} → %{redirect_url}\n" http://10.42.0.1/generate_204

echo "ÉXITO: hotspot + portal cautivo funcionando en emulación."
echo "Para restaurar: nmcli con down romeflix-hotspot; systemctl start romeflix-mode"
