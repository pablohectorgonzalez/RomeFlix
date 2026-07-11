# RomeFlix — Portal de configuración WiFi

Portal cautivo que se sirve desde el hotspot `RomeFlix-Setup` (modo setup) para
conectar la Raspberry Pi a la red WiFi de casa. En producción corre como root
(`romeflix-portal.service`) en el puerto 80 y usa `nmcli` y `systemctl`.

## Estructura

```
portal/
├── package.json      # dependencia única: express
├── src/
│   ├── index.js      # servidor HTTP, API y redirecciones de portal cautivo
│   └── network.js    # wrapper de nmcli (con modo simulado para desarrollo)
└── web/              # asistente de configuración (HTML/CSS/JS vanilla, español)
```

## API

| Endpoint | Descripción |
|---|---|
| `GET /api/networks` | `{ networks: [{ ssid, signal, security }] }` — escaneo con nmcli, sin duplicados ni SSID vacíos, orden por señal |
| `POST /api/connect` | body `{ ssid, password }`; responde al momento `{"status":"connecting","hostname":"<hostname>.local"}` (hostname real del equipo; `romeflix.local` en una instalación estándar) y ejecuta la conexión ~2 s después |
| `GET /api/state` | `{ mode: "hotspot\|connecting\|connected\|failed", ssid?, ip?, lastError? }` |
| `GET /api/device` | `{ hostname, version, model }` |
| `/generate_204`, `/gen_204`, `/hotspot-detect.html`, `/library/test/success.html`, `/ncsi.txt`, `/connecttest.txt`, `/success.txt`, `/canonical.html` | `302 → http://10.42.0.1/` (detección de portal cautivo) |

## Probar en modo simulado (cualquier Linux/Mac, sin nmcli ni root)

```bash
cd portal
npm install
ROMEFLIX_PORTAL_MOCK=1 npm start     # o: npm run mock
```

Abre <http://localhost:8090> en el navegador.

Comportamiento del modo simulado (`ROMEFLIX_PORTAL_MOCK=1`):

- **Redes falsas realistas** (incluye una red abierta, un SSID con `:` para
  probar el parseo del formato terse de nmcli, duplicados que se deduplican y
  la señal varía un poco en cada escaneo).
- **Conexión simulada**: tarda ~5 s (más los 2 s de retardo inicial).
  - Con contraseña **`fail`** → la conexión falla con «Contraseña incorrecta»
    y el estado vuelve a `failed` (permite probar el flujo de error completo).
  - Con cualquier otra contraseña (o en la red abierta «Cafetería Libre»)
    → termina en `connected`.
- No se ejecuta ningún `nmcli` ni `systemctl` real.

Variables de entorno:

| Variable | Efecto |
|---|---|
| `ROMEFLIX_PORTAL_PORT` | puerto de escucha (por defecto 80; 8090 en modo simulado) |
| `ROMEFLIX_PORTAL_MOCK=1` | activa el modo simulado |

Prueba rápida de la API desde otra terminal:

```bash
curl -s localhost:8090/api/networks | python3 -m json.tool
curl -s -X POST localhost:8090/api/connect \
  -H 'Content-Type: application/json' \
  -d '{"ssid":"MiCasa WiFi","password":"fail"}'
watch -n1 curl -s localhost:8090/api/state   # connecting → failed en ~7 s
```

## Flujo real (en la Raspberry Pi)

1. `romeflix-mode.service` detecta que no hay red configurada, levanta el
   hotspot `RomeFlix-Setup` y arranca `romeflix-portal.service`.
2. El usuario se conecta al hotspot; el sistema operativo detecta el portal
   cautivo (DNS `address=/#/10.42.0.1` + redirecciones 302) y abre el asistente.
3. El usuario elige red y contraseña. El portal responde de inmediato y ~2 s
   después baja el hotspot y ejecuta `nmcli dev wifi connect` (timeout 45 s,
   sin shell, argumentos como array).
4. Si conecta: ~3 s después `systemctl enable romeflix.service`,
   `systemctl disable romeflix-portal.service` y `systemctl start
   romeflix.service` (el `Conflicts=` entre unidades detiene el portal).
5. Si falla: se borra la conexión fallida, se restaura el hotspot y
   `GET /api/state` devuelve `mode:"failed"` con `lastError` legible; la UI
   vuelve a la lista de redes.
