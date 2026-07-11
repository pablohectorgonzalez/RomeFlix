# RomeFlix — Construcción de la imagen OS

`build.sh` genera una imagen lista para flashear (`romeflix-<versión>.img.xz`) a partir de la
imagen oficial de **Raspberry Pi OS Lite arm64 (Bookworm)**, con RomeFlix y todas sus
dependencias preinstaladas. Al arrancar la Raspberry Pi por primera vez, si no hay red
configurada, levanta el hotspot **RomeFlix-Setup** con portal cautivo para elegir la red WiFi.

## Requisitos del host

- Linux **x86_64** o **arm64** con acceso root (`sudo`).
- Conexión a internet (descarga de la imagen base y de paquetes apt/npm).
- Unos **8 GiB libres** en el directorio de trabajo.
- Una copia **completa** del repositorio RomeFlix (el script instala `server/`, `portal/`,
  `web/` y `system/` dentro de la imagen).

### Paquetes en Debian / Ubuntu

```bash
sudo apt update
sudo apt install qemu-user-static binfmt-support xz-utils parted e2fsprogs dosfstools curl rsync openssl
```

### Paquetes en Fedora

```bash
sudo dnf install qemu-user-static-aarch64 xz parted e2fsprogs dosfstools curl rsync openssl util-linux
```

En Fedora el registro binfmt viene incluido con `qemu-user-static-aarch64`; si acabas de
instalarlo, actívalo con `sudo systemctl restart systemd-binfmt`.

> Si el host ya es **arm64** (por ejemplo, otra Raspberry Pi), no se necesita qemu ni binfmt.

Puedes comprobar que la emulación está activa con:

```bash
cat /proc/sys/fs/binfmt_misc/qemu-aarch64   # debe empezar por "enabled"
```

## Uso

```bash
cd image
sudo ./build.sh
```

El resultado queda en `image/out/`:

- `romeflix-<versión>.img.xz` — imagen comprimida lista para flashear
- `romeflix-<versión>.img.xz.sha256` — suma de verificación

La descarga de la imagen base se cachea en `image/work/`; las siguientes ejecuciones
reutilizan la caché si la suma SHA256 coincide.

### Variables de entorno (opcionales)

| Variable | Por defecto | Descripción |
|---|---|---|
| `RPI_OS_URL` | release oficial 2025-05-13 (Bookworm Lite arm64) | URL de la imagen base `.img.xz` |
| `RPI_OS_SHA256` | suma de la release por defecto | SHA256 esperada de la imagen base (cámbiala junto con la URL) |
| `ROMEFLIX_VERSION` | `1.0.0` | Versión que aparece en el nombre del archivo generado |
| `WORK_DIR` | `image/work` | Directorio de trabajo (descargas, imagen sin comprimir, punto de montaje) |
| `OUT` | `image/out` | Directorio de salida |

Ejemplo:

```bash
sudo ROMEFLIX_VERSION=1.1.0 WORK_DIR=/mnt/scratch/work OUT=/mnt/scratch/out ./build.sh
```

## Flashear la imagen

### Con Raspberry Pi Imager (recomendado)

1. Abre Raspberry Pi Imager y en «Sistema operativo» elige **«Usar imagen personalizada»**.
2. Selecciona el archivo `romeflix-<versión>.img.xz` (no hace falta descomprimirlo).
3. Elige la tarjeta SD y escribe la imagen.
4. **Importante:** si Imager ofrece «aplicar ajustes de personalización del SO», responde
   **NO**. La imagen ya trae usuario, hostname y servicios configurados; la personalización
   de Imager los sobrescribiría.

### Con `dd`

```bash
xz -dc romeflix-<versión>.img.xz | sudo dd of=/dev/sdX bs=4M status=progress conv=fsync
```

Sustituye `/dev/sdX` por el dispositivo de tu tarjeta SD (compruébalo con `lsblk`;
un dispositivo equivocado destruirá sus datos).

Verifica la descarga/copia con:

```bash
sha256sum -c romeflix-<versión>.img.xz.sha256
```

## Primer arranque

1. Inserta la tarjeta SD en una Raspberry Pi 4 o 5, conecta uno o más discos USB con tus
   vídeos y enciéndela. El primer arranque tarda 1–2 minutos extra: Raspberry Pi OS expande
   automáticamente el sistema de archivos a toda la tarjeta.
2. **Si conectaste cable ethernet** (o preconfiguraste el WiFi, ver abajo): la Pi arranca
   directamente en modo normal. Abre `http://romeflix.local` desde cualquier dispositivo de
   la red.
3. **Si no hay red configurada**: la Pi crea el hotspot WiFi abierto **`RomeFlix-Setup`**.
   Conéctate a él desde el móvil o el portátil; el portal de configuración se abre solo
   (portal cautivo). Si no se abre, visita `http://10.42.0.1/`. Elige tu red WiFi, introduce
   la contraseña y espera: la Pi se conecta a tu red y a partir de ahí estará disponible en
   `http://romeflix.local`.

## Preconfiguración headless (opcional)

Para que la Pi se conecte a tu WiFi directamente en el primer arranque, sin pasar por el
hotspot: tras flashear, monta la partición **boot** de la tarjeta (la que ve cualquier
sistema operativo, etiquetada `bootfs`) y crea el archivo `romeflix-setup.txt`
(en la Pi será `/boot/firmware/romeflix-setup.txt`) con líneas `CLAVE=VALOR`:

```
WIFI_SSID=MiRedWifi
WIFI_PASSWORD=mi-contraseña
HOSTNAME=romeflix
```

- `WIFI_SSID` y `WIFI_PASSWORD`: red WiFi a la que conectarse.
- `HOSTNAME` (opcional): nombre del equipo; por defecto `romeflix` (→ `romeflix.local`).

En el primer arranque el archivo se aplica y se renombra a `romeflix-setup.txt.applied`
(para no reaplicarlo y no dejar la contraseña a la vista).

## Acceso SSH y credenciales por defecto

El servicio SSH viene activado. Credenciales por defecto:

- **Usuario:** `romeflix`
- **Contraseña:** `romeflix`

```bash
ssh romeflix@romeflix.local
```

**Cambia la contraseña inmediatamente** tras el primer inicio de sesión:

```bash
passwd
```

El usuario `romeflix` pertenece al grupo `sudo`, así que puede administrar el sistema.

### Cambiar la contraseña antes del primer arranque

La partición boot contiene `userconf.txt`, que Raspberry Pi OS aplica en el primer
arranque. El archivo debe consistir en **una única línea** con el formato:

```
usuario:hash
```

Importante: el servicio de primer arranque de Raspberry Pi OS solo lee la **primera
línea** del archivo, así que no admite comentarios ni líneas adicionales. Genera el
hash con:

```bash
openssl passwd -6 'mi-contraseña-segura'
```

y sustituye el hash en el `userconf.txt` de la tarjeta ya flasheada, manteniendo el
usuario `romeflix`. El archivo `userconf.txt.example` de este directorio es un ejemplo
válido tal cual (una sola línea, sin comentarios) con el hash de la contraseña por
defecto `romeflix`, generado con `openssl passwd -6 romeflix`.

## Notas

- El script no toca `cmdline.txt`: el auto-redimensionado del primer arranque de
  Raspberry Pi OS sigue funcionando tal cual.
- En la imagen, `romeflix` es el usuario de inicio de sesión (uid 1000, grupos `video`,
  `render` y `sudo`) y a la vez el usuario que ejecuta los servicios de RomeFlix. Es una
  desviación deliberada respecto a `install.sh`, que crea `romeflix` como usuario de
  sistema sin login: el mecanismo `userconf.txt` del arranque headless exige que la
  cuenta por defecto se llame `romeflix` y pueda iniciar sesión, y renombra el primer
  usuario (uid 1000) de la imagen a ese nombre. `build.sh` ya deja ese usuario renombrado
  a `romeflix` dentro de la imagen, de modo que el primer arranque solo aplica la
  contraseña.
- La limpieza (desmontajes y dispositivos loop) está garantizada incluso si la
  construcción falla a mitad.
- Para instalar RomeFlix sobre un Raspberry Pi OS ya existente sin reflashear, usa
  `install.sh` en la raíz del repositorio.
