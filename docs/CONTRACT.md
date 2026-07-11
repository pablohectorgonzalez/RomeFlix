# HomeFlix — Contrato de arquitectura (v1)

Servidor de streaming multimedia casero tipo Netflix para Raspberry Pi. Este documento es el
**contrato vinculante** entre componentes: rutas, puertos, API, formatos y flujo de arranque.
Cualquier desviación debe documentarse explícitamente.

## Visión general

- **Hardware objetivo:** Raspberry Pi 4 / 5 (arm64), Raspberry Pi OS Lite (Bookworm, Debian 12), NetworkManager.
- **Fuente multimedia:** discos USB externos, automontados en `/media/homeflix/<LABEL>`.
- **Primer arranque:** si no hay red configurada, la Pi levanta un hotspot WiFi `HomeFlix-Setup`
  con portal cautivo para elegir red WiFi. Tras conectar, opera en la red local como `http://homeflix.local`.
- **Reproducción:** direct-play cuando el navegador soporta el formato; remux o transcodificación
  progresiva con FFmpeg cuando no. **Sin HLS y sin dependencias JS externas** (todo funciona offline).
- **Idiomas:** UI y documentación en español; identificadores y comentarios de código en inglés.

## Estructura del repositorio

```
HomeFlix/
├── docs/CONTRACT.md          # este documento
├── README.md                 # (lo escribe el orquestador al final — NO tocar)
├── server/                   # backend Node.js (componente: server)
│   ├── package.json          # dep única de runtime: express
│   └── src/
│       ├── index.js          # entrypoint: config, HTTP, static, API
│       ├── config.js         # carga config + overrides por env
│       ├── library.js        # índice JSON en memoria + persistencia atómica
│       ├── scanner.js        # escaneo de /media/homeflix, ffprobe, clasificación
│       ├── streaming.js      # direct / remux / transcode con ffmpeg
│       ├── thumbnails.js     # generación de miniaturas/pósters con ffmpeg
│       ├── profiles.js       # perfiles + progreso de reproducción
│       └── api.js            # rutas /api/*
├── web/                      # frontend SPA sin build step (componente: web)
│   ├── index.html
│   ├── css/styles.css
│   └── js/  (app.js, api.js, player.js, ui.js …)
├── portal/                   # portal de configuración WiFi (componente: portal)
│   ├── package.json          # dep única: express
│   ├── src/index.js          # servidor del portal (puerto 80, modo setup)
│   ├── src/network.js        # wrapper de nmcli (con modo --mock para desarrollo)
│   └── web/                  # UI del portal (HTML/CSS/JS vanilla, español)
├── system/                   # integración de sistema (componente: system)
│   ├── systemd/
│   │   ├── homeflix.service
│   │   ├── homeflix-portal.service
│   │   ├── homeflix-mode.service          # dispatcher de arranque (oneshot)
│   │   ├── homeflix-watchdog.service      # chequeo de conectividad
│   │   ├── homeflix-watchdog.timer
│   │   └── homeflix-usbmount@.service     # montaje por dispositivo
│   ├── udev/99-homeflix-usb.rules
│   ├── networkmanager/homeflix-captive.conf   # → /etc/NetworkManager/dnsmasq-shared.d/
│   ├── avahi/homeflix.service                 # anuncio mDNS _http._tcp
│   ├── bin/
│   │   ├── homeflix-mode.sh       # decide modo normal vs hotspot
│   │   ├── homeflix-hotspot.sh    # up|down del hotspot con nmcli
│   │   ├── homeflix-usbmount.sh   # add|remove montaje USB
│   │   ├── homeflix-watchdog.sh   # fallback a hotspot si se pierde la red
│   │   └── homeflix-bootconfig.sh # aplica /boot/firmware/homeflix-setup.txt
│   └── config/config.json         # config por defecto → /etc/homeflix/config.json
├── image/                    # construcción de la imagen OS (componente: image)
│   ├── build.sh              # genera homeflix-<ver>.img.xz desde RPi OS Lite
│   ├── BUILD.md              # requisitos y uso del builder
│   └── userconf.txt.example  # usuario por defecto para arranque headless
└── install.sh                # instalación sobre un Raspberry Pi OS ya existente
```

**Propiedad de archivos:** cada componente escribe SOLO dentro de su directorio.
`install.sh` pertenece al componente **system**. `image/` pertenece al componente **image**.

## Rutas en la Raspberry Pi (instalación)

| Ruta | Contenido |
|---|---|
| `/opt/homeflix/` | copia del repo (server/, web/, portal/, system/) |
| `/etc/homeflix/config.json` | configuración |
| `/var/lib/homeflix/` | datos: `library.json`, `profiles.json`, `progress.json`, `thumbs/`, `cache/` |
| `/media/homeflix/<LABEL>/` | discos USB automontados |
| `/boot/firmware/homeflix-setup.txt` | preconfiguración opcional (wifi headless) |

Usuario de servicio: `homeflix` (system user, grupos `video,render` para acceso al codificador HW).
El portal y los scripts de red corren como **root** (necesitan nmcli/systemctl); el servidor
principal corre como `homeflix` con `AmbientCapabilities=CAP_NET_BIND_SERVICE` (puerto 80).

## Configuración (`/etc/homeflix/config.json`)

```json
{
  "port": 80,
  "mediaRoots": ["/media/homeflix"],
  "dataDir": "/var/lib/homeflix",
  "serverName": "HomeFlix",
  "transcode": { "maxHeight": 1080, "videoBitrate": "4M", "audioBitrate": "160k", "encoder": "auto" }
}
```

Overrides por variables de entorno (para desarrollo en cualquier Linux/Mac):
`HOMEFLIX_PORT`, `HOMEFLIX_MEDIA` (separado por `:`), `HOMEFLIX_DATA`, `HOMEFLIX_CONFIG`.
`encoder: "auto"` = usar `h264_v4l2m2m` si existe (Pi 4), si no `libx264 -preset veryfast`.

## Modelo de datos (`/var/lib/homeflix/library.json`)

Persistencia: JSON en disco, escrito **atómicamente** (write tmp + rename), índice en memoria.

```json
{
  "version": 1,
  "updatedAt": "2026-07-10T12:00:00Z",
  "items": {
    "<id>": {
      "id": "a1b2c3d4e5f6",          // sha1(path relativa) truncado a 12 hex
      "type": "movie|episode|video",
      "title": "…",                   // limpio: sin extensión, puntos→espacios, sin tags de calidad
      "year": 1998,                   // opcional, extraído de "(1998)" o ".1998."
      "path": "/media/homeflix/USB1/Películas/…mkv",
      "size": 123456789,
      "duration": 5400.5,             // segundos (ffprobe)
      "width": 1920, "height": 1080,
      "container": "matroska", "vcodec": "h264", "acodec": "aac",
      "category": "movies|shows|home|<carpeta-raíz>",
      "show": "Nombre Serie",         // solo episodios
      "season": 1, "episode": 2,      // solo episodios (S01E02, 1x02)
      "hasPoster": true,              // poster.jpg/folder.jpg junto al archivo o carpeta
      "addedAt": "…"                  // mtime del archivo
    }
  }
}
```

### Clasificación por carpetas (raíz de cada disco)

- `Películas|Peliculas|Movies|Cine` → `movies`
- `Series|Shows|TV` → `shows`; estructura `Serie/Temporada N|Season N/archivo SxxExx`
- `Videos|Vídeos|Familia|Casero|Home|Recuerdos` → `home`
- La coincidencia es por nombre exacto o por **primera palabra** (case/acento-insensible):
  "Videos Familiares" → `home`, "Películas de acción" → `movies`
- Cualquier otra carpeta raíz → colección propia (category = nombre de carpeta)
- Archivos sueltos en la raíz del disco → `home`
- Extensiones: `.mp4 .mkv .webm .avi .mov .m4v .mpg .mpeg .ts .wmv .flv .3gp`
- Ignorar: dotfiles, `System Volume Information`, `$RECYCLE.BIN`, `.Trash*`, muestras `sample.*`

## API del servidor (modo normal, puerto 80)

Estático: `GET /` sirve `web/`. Todas las respuestas de error: `{ "error": "mensaje" }` + status apropiado.

| Endpoint | Descripción |
|---|---|
| `GET /api/status` | `{ name, version, mode:"normal", scanning:bool, drives:[{path,label,totalBytes,freeBytes}], itemCount }` |
| `POST /api/scan` | dispara re-escaneo; `202 {"started":true}` (o `{"started":false}` si ya escanea) |
| `GET /api/library?profile=<id>` | `{ rows: [{ key, title, items:[ItemSummary] }] }` — filas: `continue` (Seguir viendo, si hay progreso), `recent` (Añadido recientemente), `movies` (Películas), `shows` (Series — una tarjeta por serie: `{id:"show:<slug>", type:"show", title, itemCount}`), `home` (Videos familiares), una fila por colección extra |
| `GET /api/items/:id` | Item completo; `resumePosition` si `?profile=` |
| `GET /api/shows/:slug` | `{ title, seasons: [{ season, episodes:[Item] }] }` |
| `GET /api/search?q=` | `{ items: [...] }` — subcadena case/acento-insensible sobre title/show |
| `GET /api/stream/:id?start=<seg>&quality=<1080|720|480|max>` | vídeo. Modos: **direct** (mp4/webm compatible → archivo con soporte Range), **remux** (códecs compatibles en mkv/mov → fMP4 `-c copy`), **transcode** (resto → fMP4 h264/aac progresivo). Header `X-HomeFlix-Mode: direct|remux|transcode`. `start` solo aplica a remux/transcode (seek virtual). Compatible direct-play: container mp4/mov+faststart o webm, vcodec h264|vp9|av1, acodec aac|mp3|opus|vorbis |
| `GET /api/thumb/:id.jpg` | miniatura 480px (frame al 20 % de duración), generada perezosamente y cacheada en `dataDir/thumbs/` |
| `GET /api/poster/:id.jpg` | poster.jpg/folder.jpg local si existe; si no → 302 a thumb |
| `GET /api/profiles` / `POST /api/profiles {name, avatar}` / `DELETE /api/profiles/:id` | perfiles; avatar = emoji; máx 8 |
| `POST /api/progress {profile, item, position, duration}` | guarda progreso (throttle en cliente cada ~10 s); >92 % = visto (se elimina de `continue`) |
| `GET /api/progress?profile=<id>` | `{ "<itemId>": { position, duration, updatedAt } }` |

`ItemSummary` = `{ id, type, title, year, duration, category, show, season, episode, progress? }`.

**Seguridad obligatoria:** los ids se resuelven SOLO vía índice de biblioteca (nunca rutas del
cliente). Validar `:id` con `^[a-f0-9]{12}$` y slugs con `^[a-z0-9-]+$`. Sin path traversal en estáticos.

### Streaming — detalles vinculantes

- Remux: `ffmpeg -ss <start> -i <in> -c copy -movflags frag_keyframe+empty_moov+default_base_moof -f mp4 pipe:`
- Transcode: igual pero `-c:v <encoder> -c:a aac`, escala a `min(quality, maxHeight)`, `Content-Type: video/mp4`, sin Content-Length (chunked).
- Matar el proceso ffmpeg cuando el cliente cierra la conexión. Máx 2 transcodificaciones simultáneas (503 si se supera).
- El reproductor web implementa **timeline virtual** para remux/transcode: barra basada en `duration`
  del item; seek = recargar `?start=N` y sumar offset a `currentTime`.

### Escáner

- Al arrancar y con `POST /api/scan`; watcher (`fs.watch`) sobre `mediaRoots` con debounce 5 s
  para detectar discos que aparecen/desaparecen.
- `ffprobe -v error -print_format json -show_format -show_streams` con concurrencia máx 2.
- Escaneo incremental: conservar metadata si `path+size+mtime` no cambió. Ítems cuyo disco está
  desconectado se marcan `offline:true` (se excluyen de las filas, no se borran).

## Portal WiFi (modo setup, puerto 80)

UI en español, misma estética que la app (dark, logo HomeFlix). Corre como root.

| Endpoint | Descripción |
|---|---|
| `GET /` | UI del portal |
| `GET /api/networks` | `{ networks: [{ ssid, signal (0-100), security }] }` — `nmcli -t -f SSID,SIGNAL,SECURITY dev wifi list --rescan yes`, dedup por ssid (mejor señal), sin ssid vacíos ni `HomeFlix-Setup` |
| `POST /api/connect {ssid, password}` | responde inmediatamente `{"status":"connecting","hostname":"homeflix.local"}` y a los 2 s: baja hotspot → `nmcli dev wifi connect` (timeout 45 s) → si OK: marca configurado, `systemctl disable --now homeflix-portal`, arranca `homeflix.service`; si falla: borra la conexión fallida y restaura hotspot con `lastError` |
| `GET /api/state` | `{ mode:"hotspot|connecting|connected|failed", ssid?, ip?, lastError? }` |
| `GET /api/device` | `{ hostname, version, model }` (model desde `/proc/device-tree/model`) |
| Captive-portal | `/generate_204`, `/gen_204`, `/hotspot-detect.html`, `/library/test/success.html`, `/ncsi.txt`, `/connecttest.txt`, `/success.txt`, `/canonical.html` → `302 http://10.42.0.1/` |

Modo desarrollo: `HOMEFLIX_PORTAL_MOCK=1` simula nmcli (lista falsa, conexión que tarda 5 s,
falla si password = "fail") y puerto `HOMEFLIX_PORTAL_PORT` (default 8090 en mock).

## Flujo de arranque y red

```
boot → homeflix-mode.service (oneshot, root)
  1. homeflix-bootconfig.sh: si existe /boot/firmware/homeflix-setup.txt
     (líneas KEY=VALUE: WIFI_SSID, WIFI_PASSWORD, HOSTNAME) → crear conexión NM,
     aplicar hostname, renombrar a .applied
  2. esperar NetworkManager (máx 30 s)
  3. ¿ethernet con carrier o conexión wifi guardada (≠ homeflix-hotspot)?
     SÍ → systemctl start homeflix.service
     NO → homeflix-hotspot.sh up + systemctl start homeflix-portal.service
```

- Hotspot: `nmcli con add type wifi ifname wlan0 con-name homeflix-hotspot autoconnect no
  ssid HomeFlix-Setup mode ap ipv4.method shared` (abierto, sin clave; banda bg canal 6).
  NetworkManager en modo shared da `10.42.0.1/24` + DHCP/DNS propios.
- Portal cautivo DNS: `system/networkmanager/homeflix-captive.conf` → instalado en
  `/etc/NetworkManager/dnsmasq-shared.d/` con `address=/#/10.42.0.1`.
- **Watchdog** (timer cada 2 min, solo en modo normal): si no hay conectividad
  (`nmcli networking connectivity check` = none y sin carrier ethernet) durante 3 chequeos
  seguidos y hay wifi guardada inalcanzable → volver a modo hotspot para reconfigurar.
- mDNS: hostname `homeflix` + avahi-daemon → `http://homeflix.local`; el servicio avahi
  anuncia `_http._tcp` puerto 80.
- `homeflix.service` y `homeflix-portal.service` declaran `Conflicts=` entre sí (ambos puerto 80).

## Automontaje USB

- udev rule: `KERNEL=="sd[a-z][0-9]"` (+ mmcblk externos no-root si aplica) con
  `ENV{ID_FS_USAGE}=="filesystem"` → `SYSTEMD_WANTS=homeflix-usbmount@%k.service`.
- `homeflix-usbmount.sh add sdX1`: monta en `/media/homeflix/<LABEL|UUID>` (sanear label:
  `[A-Za-z0-9._-]`, resolver colisiones con sufijo `-2`), `ro`-fallback si rw falla,
  opciones según fs: vfat/exfat/ntfs → `uid=homeflix,gid=homeflix,fmask=0133,dmask=0022`;
  ext4 → mount normal. `remove` → umount lazy + rmdir.
- Soportar: ext4, vfat, exfat, ntfs (paquetes `exfatprogs`, `ntfs-3g`).
- El watcher del servidor detecta el cambio en `/media/homeflix` y re-escanea (sin IPC extra).

## Imagen OS (`image/build.sh`)

- Host de build: Linux x86_64 (o arm64) con root; deps: `qemu-user-static binfmt-support xz-utils
  parted e2fsprogs dosfstools curl` (verificar al inicio, mensajes claros).
- Base: Raspberry Pi OS Lite arm64 Bookworm oficial (URL + SHA256 parametrizables arriba del script).
- Pasos: descargar y verificar → descomprimir → `truncate +2G` + `parted` resize part2 + `resize2fs`
  → losetup + mount (root + boot en `rootfs/boot/firmware`) → copiar `qemu-aarch64-static` →
  chroot: `apt-get install -y nodejs npm ffmpeg dnsmasq-base avahi-daemon exfatprogs ntfs-3g`
  → rsync repo a `/opt/homeflix` (excluir `.git`, `image/`, `docs/`, `node_modules`) →
  `npm ci --omit=dev` en server y portal dentro del chroot → crear usuario `homeflix` →
  instalar units/udev/avahi/nm configs desde `system/` → `systemctl enable` homeflix-mode,
  watchdog.timer, avahi, ssh → hostname `homeflix` → `userconf.txt` en boot (usuario `homeflix`,
  password `homeflix`, hash con openssl) → limpiar (apt clean, logs, qemu binary) → umount →
  `xz -T0` → `homeflix-<versión>.img.xz` + SHA256. Versión = `HOMEFLIX_VERSION` o `1.0.0`.
- No romper el auto-resize de primer arranque de RPi OS (no tocar `cmdline.txt` salvo necesario).
- `install.sh` (repo raíz): mismo resultado sobre un RPi OS ya instalado (apt + copiar + enable),
  idempotente, con `--uninstall`.

## Frontend web (`web/`)

SPA vanilla (ES modules, sin build, sin CDNs). Estética Netflix oscura: fondo `#0b0b0f`,
acento rojo `#e50914`, tipografía system-ui. Rutas hash (`#/home`, `#/item/<id>`,
`#/show/<slug>`, `#/player/<id>`, `#/search`, `#/settings`).

1. **Selector de perfil** (primera pantalla; recordar en localStorage; avatares emoji, crear/borrar).
2. **Home**: hero destacado (item aleatorio de `recent` con thumb de fondo) + filas horizontales
   con scroll (drag + botones flecha), tarjetas con thumb, título, progreso (barra roja), hover-zoom.
3. **Detalle**: modal/página con poster, metadata, botón ▶ Reproducir / Reanudar; series → temporadas/episodios.
4. **Reproductor**: `<video>` fullscreen con controles propios (play/pausa, barra con seek virtual
   según `X-HomeFlix-Mode`/metadata, volumen, ±10 s, fullscreen, selector de calidad para
   transcode, "siguiente episodio" en series). Guardar progreso cada 10 s y en pause/unload.
   Atajos: espacio, ←/→, F, M. Auto-ocultar controles a los 3 s.
5. **Búsqueda** con debounce 300 ms. **Ajustes**: estado del servidor, discos y espacio,
   botón re-escanear, versión.

Estados vacíos amables (ej. "Conecta un disco USB con tus videos para empezar").
Responsive: TV/desktop/tablet/móvil. Accesible por teclado.

## Criterios de calidad globales

- Node ≥ 18, CommonJS o ESM coherente por paquete, `express` como única dependencia de runtime.
- Nada de placeholders/TODOs: todo el código funcional y completo.
- Scripts bash: `set -euo pipefail`, shellcheck-clean razonable, comprobar prerrequisitos.
- Los servicios systemd usan rutas absolutas de `/opt/homeflix`.
- Todo texto visible al usuario final en español.
