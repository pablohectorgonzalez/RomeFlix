# RomeFlix 🎬

Tu servidor de streaming casero, en una Raspberry Pi o en tu computadora. Conecta tus
discos con videos familiares, películas y series, y RomeFlix construye automáticamente
una plataforma de streaming para toda la casa: portadas, filas por categoría, perfiles, "seguir viendo" y
reproducción en cualquier navegador — todo **100 % local, sin internet ni cuentas**.

**¿Solo quieres probarlo?** Ve a [En tu computadora](#opción-c--en-tu-computadora-linux):
son dos comandos.

## Cómo funciona (Raspberry Pi)

1. **Flashea** la imagen `romeflix-x.y.z.img.xz` en una microSD con Raspberry Pi Imager.
2. **Primer arranque**: la Pi crea la red WiFi abierta **`RomeFlix-Setup`**. Conéctate
   desde el teléfono; el portal cautivo se abre solo y te deja elegir tu red WiFi de casa.
3. La Pi se conecta a tu red y desde entonces vive en **`http://romeflix.local`**.
4. **Conecta un disco USB** con tus videos: se monta solo, se escanea solo, y en segundos
   aparece tu catálogo con miniaturas generadas automáticamente.

Si la Pi pierde tu WiFi (te mudaste, cambiaste el router), un watchdog la devuelve al
modo `RomeFlix-Setup` para reconfigurarla — nunca se queda inaccesible.

## Organiza tus discos así

```
USB/
├── Películas/            → fila "Películas"  (también "Movies", "Cine"…)
│   └── La Gran Aventura (2019).mp4
├── Series/               → fila "Series", agrupadas con temporadas
│   └── Mi Serie/Temporada 1/Mi.Serie.S01E01.mkv
├── Videos Familiares/    → fila "Videos familiares" ("Videos", "Recuerdos"…)
└── Otra Carpeta/         → su propia fila como colección
```

Nombres flexibles: se ignoran mayúsculas y acentos y basta la primera palabra
("Películas de acción" cuenta como Películas). Formatos: mp4, mkv, webm, avi, mov, y más
— lo que el navegador no reproduce directo se remuxa o transcodifica al vuelo con FFmpeg.

## Instalación

### Opción A — Imagen OS (recomendada)

```bash
cd image && sudo ./build.sh        # genera romeflix-1.0.0.img.xz (ver image/BUILD.md)
```

Flashéala con Raspberry Pi Imager. SSH: `romeflix` / `romeflix` (cámbiala al entrar).
Preconfiguración headless opcional: crea `romeflix-setup.txt` en la partición boot con
`WIFI_SSID=...`, `WIFI_PASSWORD=...`, `HOSTNAME=...`.

### Opción B — Sobre un Raspberry Pi OS existente

```bash
sudo ./install.sh --set-hostname   # instala paquetes, servicios y arranca RomeFlix
```

### Opción C — En tu computadora (Linux)

Necesitas [Node.js](https://nodejs.org) 18 o superior, `git` y `ffmpeg`.

```bash
git clone https://github.com/pablohectorgonzalez/RomeFlix.git
cd RomeFlix && ./run-native.sh
```

La primera vez instala sus dependencias. Después abre **http://localhost:8080**, crea tu
perfil y ve a **Ajustes → Carpeta de videos** para elegir de dónde tomar las películas:
una carpeta o un disco externo. Hay dos formas de leerla:

- **Respetar mis carpetas**: usa tu orden (Películas, Series, temporadas…).
- **Ordenar por nombre**: separa películas y series por el nombre del archivo (`S01E01`).

Si agregas videos después, pulsa **Volver a escanear**. Tus archivos nunca se mueven ni se
modifican. Para verlo en la TV o el celular, abre `http://<IP de tu computadora>:8080`
desde la misma red (puede que tengas que permitir el puerto 8080 en el firewall).

> **Fedora:** el `ffmpeg-free` que viene de serie no trae H.264 y RomeFlix no detectará tus
> videos. Instala el `ffmpeg` completo de RPM Fusion, o pon un `ffmpeg` y un `ffprobe`
> estáticos en `~/.local/bin`.

Las opciones (puerto, carpeta de datos…) están al principio de
[run-native.sh](run-native.sh).

### Para desarrollar

- **Solo el servidor web** (Linux/Mac, con los videos de ejemplo del repo):
  ```bash
  cd server && npm install
  ROMEFLIX_PORT=8080 ROMEFLIX_MEDIA=../sample-media ROMEFLIX_DATA=../.data npm start
  ```
- **La Raspberry Pi completa emulada con QEMU** (OS real, automontaje USB, systemd):
  ver **[emulation/README.md](emulation/README.md)**.
- **El portal WiFi sin hardware**: `ROMEFLIX_PORTAL_MOCK=1 node portal/src/index.js`
  → http://localhost:8090.
- **La versión para navegadores de TV antiguos** (`web/js/legacy.js`) se genera a partir de
  `web/js/`: si lo tocas, `npm install --no-save esbuild && web/build-legacy.sh`.

## Seguridad

RomeFlix está pensado para **la red de tu casa** y no tiene usuarios ni contraseñas:
cualquiera conectado a tu WiFi puede ver tu biblioteca y cambiar los ajustes. **No abras su
puerto a internet.** Para verlo desde fuera usa una VPN como WireGuard o Tailscale.

En la imagen para Raspberry Pi, cambia la contraseña de SSH por defecto al entrar.

## Arquitectura

| Componente | Qué es |
|---|---|
| [server/](server/) | Backend Node.js (Express como única dependencia): escáner con ffprobe, biblioteca JSON, API REST, streaming direct-play/remux/transcode con soporte Range, miniaturas, perfiles y progreso |
| [web/](web/) | SPA vanilla estilo Netflix (sin build, sin CDNs): perfiles, hero, filas, detalle de series, reproductor con timeline virtual, búsqueda, ajustes |
| [portal/](portal/) | Portal cautivo de configuración WiFi (modo hotspot del primer arranque) |
| [system/](system/) | Integración: units systemd, dispatcher de modo, automontaje USB por udev, watchdog de conectividad, mDNS (avahi), config de NetworkManager |
| [image/](image/) | Generador de la imagen OS a partir de Raspberry Pi OS Lite oficial (chroot + qemu) |
| [share/](share/) | RomeFlix Mesh: compartición P2P descentralizada de la biblioteca entre nodos de confianza (peerflix) |
| [android/](android/) | Cliente nativo Android (Kotlin + Compose + Media3) para Android TV y móvil |
| [emulation/](emulation/) | Banco de pruebas: Raspberry Pi emulada en QEMU sin hardware |
| [docs/CONTRACT.md](docs/CONTRACT.md) · [MESH.md](docs/MESH.md) · [ANDROID.md](docs/ANDROID.md) | Contratos de arquitectura |

**Rutas en la Pi:** app en `/opt/romeflix`, datos en `/var/lib/romeflix`, config en
`/etc/romeflix/config.json`, discos en `/media/romeflix/<ETIQUETA>`.

**Hardware:** Raspberry Pi 4 o 5 (64 bits). En Pi 4 la transcodificación usa el
codificador por hardware (`h264_v4l2m2m`); el direct-play y el remux (la mayoría de los
casos) apenas consumen CPU en ambas.

## Cliente Android (TV + móvil)

App nativa **Kotlin + Jetpack Compose + Media3/ExoPlayer**, un solo APK para **Android TV**
(navegación por control remoto con Compose‑for‑TV) y **celular/tablet** (táctil). Ver
[android/README.md](android/README.md) y el contrato [docs/ANDROID.md](docs/ANDROID.md).

Accede a tu biblioteca de forma **híbrida**:
- **Cliente del servidor**: descubre el Pi por mDNS (`romeflix.local`), navega la biblioteca por
  la API REST y reproduce por los endpoints del servidor (direct/remux/transcode y el mesh); muestra
  pósters, ratings y sinopsis reales.
- **Nodo P2P directo**: motor de torrent nativo (**jlibtorrent**, descarga secuencial +
  `setPieceDeadline`, servido a ExoPlayer por un HTTP local con Range — el equivalente de peerflix)
  que se une al enjambre y reproduce **sin depender de que el Pi esté encendido**. El código de
  invitación `RFX1-` y el catálogo firmado (ed25519) son byte‑compatibles con la malla del Pi.

```bash
# Se compila en Android Studio (no incluye el SDK aquí):
cd android && ./gradlew :app:assembleDebug     # → app/build/outputs/apk/debug/app-debug.apk
```

## API rápida

`GET /api/library` · `GET /api/items/:id` · `GET /api/stream/:id?start=&quality=` ·
`GET /api/search?q=` · `GET /api/thumb/:id.jpg` · `POST /api/scan` · `GET /api/status` ·
perfiles y progreso en `/api/profiles` y `/api/progress`. Detalle completo en
[docs/CONTRACT.md](docs/CONTRACT.md).

## Contenido

RomeFlix no incluye películas ni series, ni las busca por ti: reproduce los archivos que ya
tienes. Los videos de `sample-media/` son cartas de ajuste generadas con FFmpeg. Usa la malla
P2P solo con contenido propio o del que tengas derechos.

## Licencia

[MIT](LICENSE). Puedes usarlo, modificarlo y compartirlo. Las dependencias conservan sus
propias licencias.

Proyecto personal, sin relación con Netflix ni con ningún otro servicio de streaming.
