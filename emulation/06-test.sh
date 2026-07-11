#!/usr/bin/env bash
# Batería de pruebas end-to-end contra la RomeFlix del Pi emulado (vía hostfwd 8080→80):
# estado, automontaje del USB, biblioteca, búsqueda, miniaturas y streaming con Range.
set -euo pipefail
source "$(dirname "$0")/env.sh"
require curl python3

BASE="http://localhost:$HTTP_PORT"
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); printf '  \033[1;32m✔\033[0m %s\n' "$*"; }
bad()  { FAIL=$((FAIL+1)); printf '  \033[1;31m✘\033[0m %s\n' "$*"; }

# Ejecuta un script Python (leído de stdin) con el cuerpo JSON de una URL en la variable BODY.
# Devuelve 0/1 según el exit del script; su stdout se muestra indentado.
pycheck() { # pycheck <url> <script-args…> <<'PY' ... PY
  local url="$1"; shift
  local body; body="$(curl -fsS "$url" 2>/dev/null)" || { echo "    (sin respuesta de $url)"; return 1; }
  HFX_BODY="$body" python3 "$@" 2>&1
}

msg "Esperando a que $BASE responda…"
for i in $(seq 1 60); do
  curl -fsS -m 5 "$BASE/api/status" >/dev/null 2>&1 && break
  [ "$i" = 60 ] && die "el servidor no responde — ¿corre romeflix.service en el huésped?"
  sleep 5
done

msg "Disparando escaneo y esperando a que termine…"
curl -fsS -X POST "$BASE/api/scan" >/dev/null 2>&1 || true
for i in $(seq 1 60); do
  scanning="$(curl -fsS "$BASE/api/status" | python3 -c 'import sys,json; print(json.load(sys.stdin)["scanning"])' 2>/dev/null || echo True)"
  [ "$scanning" = "False" ] && break
  sleep 5
done

msg "1/6 · /api/status"
if pycheck "$BASE/api/status" - <<'PY'
import os, json
d = json.loads(os.environ["HFX_BODY"])
assert d["mode"] == "normal", d["mode"]
print("    name=%s items=%s discos=%s" % (d["name"], d["itemCount"], len(d["drives"])))
PY
then ok "status válido en modo normal"; else bad "status inválido"; fi

if pycheck "$BASE/api/status" - <<'PY'
import os, json
d = json.loads(os.environ["HFX_BODY"])
labels = [ (x.get("label") or x.get("path","")) for x in d["drives"] ]
assert any("USB1" in l for l in labels), labels
PY
then ok "el disco USB virtual (USB1) está montado y detectado"; else bad "USB1 no aparece en drives"; fi

msg "2/6 · biblioteca"
if pycheck "$BASE/api/library" - <<'PY'
import os, json
rows = {r["key"]: r for r in json.loads(os.environ["HFX_BODY"])["rows"]}
need = {"movies": 2, "shows": 1}
for k, n in need.items():
    assert k in rows, "falta fila %s: %s" % (k, list(rows))
    assert len(rows[k]["items"]) >= n, "fila %s: %d items (esperaba %d)" % (k, len(rows[k]["items"]), n)
assert any(k == "home" or k.startswith("col-") for k in rows), "falta fila home/colección: %s" % list(rows)
print("    filas: %s" % {k: len(r["items"]) for k, r in rows.items()})
PY
then ok "biblioteca: películas, serie y videos familiares clasificados"; else bad "biblioteca incompleta"; fi

msg "3/6 · búsqueda acento-insensible"
if pycheck "$BASE/api/search?q=aventura" - <<'PY'
import os, json
items = json.loads(os.environ["HFX_BODY"])["items"]
assert len(items) >= 1, "sin resultados"
print("    %d resultado(s) para 'aventura'" % len(items))
PY
then ok "búsqueda responde"; else bad "búsqueda sin resultados"; fi

msg "4/6 · detalle de serie"
SLUG="$(curl -fsS "$BASE/api/library" | python3 -c 'import sys,json
rows={r["key"]:r for r in json.load(sys.stdin)["rows"]}
print(rows["shows"]["items"][0]["id"].split(":",1)[1])' 2>/dev/null || echo "")"
if [ -n "$SLUG" ] && pycheck "$BASE/api/shows/$SLUG" - <<'PY'
import os, json
d = json.loads(os.environ["HFX_BODY"])
assert d["seasons"] and d["seasons"][0]["episodes"], "sin episodios"
print("    serie '%s': %d temporada(s), %d episodio(s)" % (d["title"], len(d["seasons"]), len(d["seasons"][0]["episodes"])))
PY
then ok "temporadas y episodios de '$SLUG'"; else bad "no se pudo leer la serie"; fi

msg "5/6 · streaming con Range"
ID="$(curl -fsS "$BASE/api/library" | python3 -c 'import sys,json
rows={r["key"]:r for r in json.load(sys.stdin)["rows"]}
print(rows["movies"]["items"][0]["id"])' 2>/dev/null || echo "")"
if [ -n "$ID" ]; then
  HDRS="$(curl -fsS -D- -o /dev/null -H "Range: bytes=0-1023" "$BASE/api/stream/$ID")"
  CODE="$(echo "$HDRS" | grep -oiE "^HTTP/[0-9.]+ [0-9]+" | awk '{print $2}')"
  MODE="$(echo "$HDRS" | grep -oiE "x-romeflix-mode: [a-z]+" | awk '{print $2}')"
  if echo "$CODE" | grep -qE "20(0|6)"; then ok "stream $CODE (modo: ${MODE:-?}) con Range"; else bad "Range devolvió $CODE"; fi
else bad "no hay película para probar stream"; fi

msg "6/6 · miniatura (ffmpeg dentro del huésped, paciencia)"
T0=$(date +%s)
if [ -n "$ID" ] && curl -fsS -m 300 -o "$WORK_DIR/thumb-test.jpg" "$BASE/api/thumb/$ID.jpg" \
   && python3 -c "import sys; d=open('$WORK_DIR/thumb-test.jpg','rb').read(); sys.exit(0 if d[:2]==b'\xff\xd8' and len(d)>1000 else 1)"; then
  ok "miniatura JPEG generada en $(( $(date +%s) - T0 ))s ($(stat -c%s "$WORK_DIR/thumb-test.jpg") bytes)"
else bad "miniatura no generada"; fi

echo
if [ "$FAIL" = 0 ]; then
  msg "TODO OK ($PASS pruebas). Abre http://localhost:$HTTP_PORT en el navegador para ver la interfaz."
else
  msg "$PASS OK, $FAIL fallos — revisa arriba."; exit 1
fi
