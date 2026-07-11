# HomeFlix 🎬

Tu Netflix casero en una Raspberry Pi. Conecta tus discos USB con videos familiares,
películas y series, y HomeFlix construye automáticamente una plataforma de streaming
para toda la casa: portadas, filas por categoría, perfiles, "seguir viendo" y
reproducción en cualquier navegador — todo **100 % local, sin internet ni cuentas**.

## Cómo funciona

1. **Flashea** la imagen `homeflix-x.y.z.img.xz` en una microSD con Raspberry Pi Imager.
2. **Primer arranque**: la Pi crea la red WiFi abierta **`HomeFlix-Setup`**. Conéctate
   desde el teléfono; el portal cautivo se abre solo y te deja elegir tu red WiFi de casa.
3. La Pi se conecta a tu red y desde entonces vive en **`http://homeflix.local`**.
4. **Conecta un disco USB** con tus videos: se monta solo, se escanea solo, y en segundos
   aparece tu catálogo con miniaturas generadas automáticamente.

Si la Pi pierde tu WiFi (te mudaste, cambiaste el router), un watchdog la devuelve al
modo `HomeFlix-Setup` para reconfigurarla — nunca se queda inaccesible.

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
cd image && sudo ./build.sh        # genera homeflix-1.0.0.img.xz (ver image/BUILD.md)
```

Flashéala con Raspberry Pi Imager. SSH: `homeflix` / `homeflix` (cámbiala al entrar).
Preconfiguración headless opcional: crea `homeflix-setup.txt` en la partición boot con
`WIFI_SSID=...`, `WIFI_PASSWORD=...`, `HOSTNAME=...`.

### Opción B — Sobre un Raspberry Pi OS existente

```bash
sudo ./install.sh --set-hostname   # instala paquetes, servicios y arranca HomeFlix
```

### Opción C — Probar en tu computadora

- **Solo la app** (cualquier Linux/Mac con Node ≥ 18 y ffmpeg):
  ```bash
  cd server && npm install
  HOMEFLIX_PORT=8080 HOMEFLIX_MEDIA=../sample-media HOMEFLIX_DATA=../.data npm start
  ```
- **La Raspberry Pi completa emulada con QEMU** (OS real, automontaje USB, systemd):
  ver **[emulation/README.md](emulation/README.md)**.
- **El portal WiFi sin hardware**: `HOMEFLIX_PORTAL_MOCK=1 node portal/src/index.js`
  → http://localhost:8090.

## Arquitectura

| Componente | Qué es |
|---|---|
| [server/](server/) | Backend Node.js (Express como única dependencia): escáner con ffprobe, biblioteca JSON, API REST, streaming direct-play/remux/transcode con soporte Range, miniaturas, perfiles y progreso |
| [web/](web/) | SPA vanilla estilo Netflix (sin build, sin CDNs): perfiles, hero, filas, detalle de series, reproductor con timeline virtual, búsqueda, ajustes |
| [portal/](portal/) | Portal cautivo de configuración WiFi (modo hotspot del primer arranque) |
| [system/](system/) | Integración: units systemd, dispatcher de modo, automontaje USB por udev, watchdog de conectividad, mDNS (avahi), config de NetworkManager |
| [image/](image/) | Generador de la imagen OS a partir de Raspberry Pi OS Lite oficial (chroot + qemu) |
| [emulation/](emulation/) | Banco de pruebas: Raspberry Pi emulada en QEMU sin hardware |
| [docs/CONTRACT.md](docs/CONTRACT.md) | Contrato de arquitectura: rutas, API, formatos y flujo de arranque |

**Rutas en la Pi:** app en `/opt/homeflix`, datos en `/var/lib/homeflix`, config en
`/etc/homeflix/config.json`, discos en `/media/homeflix/<ETIQUETA>`.

**Hardware:** Raspberry Pi 4 o 5 (64 bits). En Pi 4 la transcodificación usa el
codificador por hardware (`h264_v4l2m2m`); el direct-play y el remux (la mayoría de los
casos) apenas consumen CPU en ambas.

## API rápida

`GET /api/library` · `GET /api/items/:id` · `GET /api/stream/:id?start=&quality=` ·
`GET /api/search?q=` · `GET /api/thumb/:id.jpg` · `POST /api/scan` · `GET /api/status` ·
perfiles y progreso en `/api/profiles` y `/api/progress`. Detalle completo en
[docs/CONTRACT.md](docs/CONTRACT.md).
