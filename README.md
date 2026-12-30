# RomeFlix 🎬

Tu servidor de streaming casero. RomeFlix toma los videos que ya tienes (películas, series,
videos familiares) y los convierte en una plataforma para toda la casa: portadas, filas por
categoría, perfiles y "seguir viendo". Todo **en tu red local, sin cuentas ni suscripciones**.

RomeFlix tiene dos partes:

| | Dónde funciona |
|---|---|
| **1. El servidor**, donde están tus videos | [Computadora con Linux](#en-tu-computadora-linux) · [Raspberry Pi 4 o 5](#en-una-raspberry-pi) |
| **2. Donde los ves** | [**Android TV**](#en-android-tv) · [**celular o tablet Android**](#en-tu-celular-o-tablet-android) · [cualquier navegador](#en-un-navegador) |

No necesitas una Raspberry Pi: basta una computadora encendida en la misma red.

**[⬇ Descargar la app para Android y Android TV (APK)](https://github.com/pablohectorgonzalez/RomeFlix/releases/latest/download/RomeFlix.apk)**

# 1. Instala el servidor

## En tu computadora (Linux)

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
modifican.

**Para verlo desde la TV o el celular** necesitas la dirección de tu computadora en la red
(algo como `192.168.1.50`), que puedes ver con:

```bash
hostname -I
```

Si salen varias, casi siempre es la que empieza por `192.168.` o la primera. Si los otros aparatos no consiguen entrar, permite el puerto 8080 en el firewall:

```bash
sudo firewall-cmd --permanent --add-port=8080/tcp && sudo firewall-cmd --reload   # Fedora
sudo ufw allow 8080/tcp                                                           # Ubuntu
```

> **Fedora:** el `ffmpeg-free` que viene de serie no trae H.264 y RomeFlix no detectará tus
> videos. Instala el `ffmpeg` completo de RPM Fusion, o pon un `ffmpeg` y un `ffprobe`
> estáticos en `~/.local/bin`.

Las opciones (puerto, carpeta de datos…) están al principio de
[run-native.sh](run-native.sh).

## En una Raspberry Pi

Necesitas una Raspberry Pi 4 o 5. Así queda una vez instalada:

1. **Flashea** la imagen `romeflix-x.y.z.img.xz` en una microSD con Raspberry Pi Imager. No hay
   una para descargar: [la generas tú](#instalar-con-la-imagen-recomendado).
2. **Primer arranque**: la Pi crea la red WiFi abierta **`RomeFlix-Setup`**. Conéctate
   desde el teléfono; el portal cautivo se abre solo y te deja elegir tu red WiFi de casa.
3. La Pi se conecta a tu red y desde entonces vive en **`http://romeflix.local`**.
4. **Conecta un disco USB** con tus videos: se monta solo, se escanea solo, y en segundos
   aparece tu catálogo con miniaturas generadas automáticamente.

Si la Pi pierde tu WiFi (te mudaste, cambiaste el router), un watchdog la devuelve al
modo `RomeFlix-Setup` para reconfigurarla — nunca se queda inaccesible.

### Organiza tus discos así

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

### Instalar con la imagen (recomendado)

```bash
cd image && sudo ./build.sh        # genera romeflix-1.0.0.img.xz (ver image/BUILD.md)
```

Flashéala con Raspberry Pi Imager. SSH: `romeflix` / `romeflix` (cámbiala al entrar).
Preconfiguración headless opcional: crea `romeflix-setup.txt` en la partición boot con
`WIFI_SSID=...`, `WIFI_PASSWORD=...`, `HOSTNAME=...`.

### Instalar sobre un Raspberry Pi OS existente

```bash
sudo ./install.sh --set-hostname   # instala paquetes, servicios y arranca RomeFlix
```

# 2. Míralo

En todos los casos, el aparato tiene que estar en **la misma red** que el servidor.

## En Android TV

Funciona en televisores y cajas con Android TV o Google TV, **Android 6 o superior**. Se maneja
con el control remoto. Para instalarla, elige una forma:

**Con la app Downloader** (lo más fácil, sin computadora):

1. En la TV, instala **Downloader** desde Google Play.
2. Dale permiso para instalar aplicaciones: *Ajustes → Aplicaciones → Seguridad y restricciones
   → Fuentes desconocidas → Downloader*. El nombre del menú cambia según la marca.
3. Abre Downloader y escribe:
   `github.com/pablohectorgonzalez/RomeFlix/releases/latest/download/RomeFlix.apk`
4. Al terminar la descarga, pulsa **Instalar**. RomeFlix aparece en la fila de aplicaciones.

**Con una memoria USB:** copia el APK, conéctala a la TV y ábrelo con un administrador de
archivos.

**Desde la computadora con `adb`:** activa la depuración en la TV (*Ajustes → Información →
pulsa 7 veces en «Compilación»*, y luego *Opciones para desarrolladores*):

```bash
adb connect <IP de la TV>:5555
adb install RomeFlix.apk
```

Después, [conecta la app con tu servidor](#conecta-la-app-con-tu-servidor).

**Con el control:** `OK` pausa, `←` `→` saltan 10 segundos, `↑` abre audio, subtítulos y
calidad, y `Atrás` sale.

> ¿Tu TV es Samsung, LG u otra sin Android? Usa [su navegador](#en-un-navegador).

## En tu celular o tablet Android

Es la misma app, con pantallas táctiles. Requiere **Android 6 o superior**.

1. Desde el celular, descarga
   [RomeFlix.apk](https://github.com/pablohectorgonzalez/RomeFlix/releases/latest/download/RomeFlix.apk).
2. Ábrelo. Android te pedirá permitir que el navegador instale aplicaciones: acéptalo solo para
   esta instalación.
3. [Conecta la app con tu servidor](#conecta-la-app-con-tu-servidor).

La app no está en Google Play, por eso Android muestra ese aviso. Para actualizar, instala el APK
nuevo encima: no pierdes nada.

## Conecta la app con tu servidor

- **Si tu servidor es una Raspberry Pi**, aparece solo en la lista. Selecciónalo y listo.
- **Si es una computadora**, añádelo a mano con la dirección que te dio `hostname -I`:
  - **En la TV:** *Añadir manualmente* → escribe la IP (`192.168.1.50`) y cambia
    el *Puerto* de `80` a `8080`.
  - **En el celular:** en *Añadir manualmente* escribe la IP y el puerto juntos:
    `192.168.1.50:8080`.

La app lo recuerda: solo se hace una vez, salvo que tu computadora cambie de dirección. Luego elige tu perfil y ya puedes ver tus videos, con
selección de audio, subtítulos y calidad.

<details>
<summary>Hacer que una computadora también aparezca sola</summary>

Deja este comando corriendo mientras uses RomeFlix (paquete `avahi-tools` en Fedora,
`avahi-utils` en Ubuntu):

```bash
avahi-publish-service RomeFlix _http._tcp 8080
```
</details>

**Si no conecta:** comprueba que `http://<IP>:8080` abre en el navegador del celular. Si no abre,
el problema es la red o el firewall, no la app. Algunas redes de invitados impiden que los
aparatos se vean entre sí.

## En un navegador

En cualquier computadora, celular o TV con navegador, abre `http://<IP del servidor>:8080`. Con
la Raspberry Pi es `http://romeflix.local`.

# Seguridad

RomeFlix está pensado para **la red de tu casa** y no tiene usuarios ni contraseñas:
cualquiera conectado a tu WiFi puede ver tu biblioteca y cambiar los ajustes. **No abras su
puerto a internet.** Para verlo desde fuera usa una VPN como WireGuard o Tailscale.

En la imagen para Raspberry Pi, cambia la contraseña de SSH por defecto al entrar.

# Para desarrolladores

## Desarrollo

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

## Compilar la app Android

Un solo APK para Android TV y móvil, en **Kotlin + Jetpack Compose + Media3/ExoPlayer**. Con
Android Studio, abre la carpeta `android/`. Sin él, necesitas **JDK 17** y el **SDK de Android 34**
(con `ANDROID_HOME` apuntando a él):

```bash
cd android && ./gradlew :app:assembleDebug     # → app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Un APK compilado por ti no se instala encima del publicado, porque la firma es distinta:
desinstala primero el otro.

La app también puede recibir contenido directamente de otro nodo RomeFlix por **P2P** (motor
jlibtorrent), sin pasar por tu servidor. Es **experimental**: fuera de tu red puede no conectar,
según tu proveedor de internet. Más detalles en [android/README.md](android/README.md) y en el
contrato [docs/ANDROID.md](docs/ANDROID.md).

## API rápida

`GET /api/library` · `GET /api/items/:id` · `GET /api/stream/:id?start=&quality=` ·
`GET /api/search?q=` · `GET /api/thumb/:id.jpg` · `POST /api/scan` · `GET /api/status` ·
perfiles y progreso en `/api/profiles` y `/api/progress`. Detalle completo en
[docs/CONTRACT.md](docs/CONTRACT.md).

# Contenido

RomeFlix no incluye películas ni series, ni las busca por ti: reproduce los archivos que ya
tienes. Los videos de `sample-media/` son cartas de ajuste generadas con FFmpeg. Usa la malla
P2P solo con contenido propio o del que tengas derechos.

# Licencia

[MIT](LICENSE). Puedes usarlo, modificarlo y compartirlo. Las dependencias conservan sus
propias licencias.

Proyecto personal, sin relación con Netflix ni con ningún otro servicio de streaming.
