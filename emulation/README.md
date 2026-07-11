# Emulación de la Raspberry Pi en tu computadora

Banco de pruebas que arranca una Raspberry Pi **emulada con QEMU** (máquina `raspi3b`,
con el kernel real de Raspberry Pi OS) para probar HomeFlix sin hardware: el sistema
operativo completo, systemd, el instalador, el automontaje USB y el servidor de streaming.

Todo corre **sin root** (particiones manipuladas con `mtools`/`parted` sobre archivos,
QEMU como usuario normal). Solo la instalación de paquetes requiere `sudo`:

```bash
sudo dnf install -y qemu-system-aarch64 mtools sshpass    # Fedora
# Debian/Ubuntu: sudo apt install qemu-system-arm mtools sshpass
```

## Uso

```bash
cd emulation
./00-check.sh            # verifica prerrequisitos
./01-fetch-base.sh       # descarga RPi OS Lite arm64 oficial (~450 MB, con caché)
./02-prepare.sh          # SD virtual: extrae kernel/DTB, inyecta usuario admin + ssh
./03-make-usb.sh         # "pendrive" FAT32 con sample-media/ y el repo empaquetado
./04-run.sh              # ¡arranca la Pi! (o ./04-run.sh --headless en 2º plano)
# en otra terminal:
./05-install-homeflix.sh # instala HomeFlix dentro del Pi emulado vía ssh (LENTO, ver abajo)
./06-test.sh             # batería end-to-end: automontaje, biblioteca, Range, thumbs
```

Después abre **http://localhost:8080** — es el puerto 80 de la Pi emulada.
SSH: `ssh -p 2222 admin@localhost` (contraseña `homeflix`).

### Probar una imagen HomeFlix ya construida

Cuando generes la imagen real con `sudo ../image/build.sh`, puedes arrancarla directamente
(no hace falta 05, ya viene instalada):

```bash
./02-prepare.sh ../image/out/homeflix-1.0.0.img.xz
./03-make-usb.sh && ./04-run.sh
./06-test.sh
```

### Probar la ruta de hotspot / primer arranque

```bash
./04-run.sh --no-net     # sin ethernet: homeflix-mode intentará el modo hotspot
```

QEMU **no emula WiFi**, así que hay dos niveles:

1. Sin más: valida que `homeflix-mode.sh` degrada con elegancia al no haber `wlan0`
   (revisa `journalctl -u homeflix-mode` en la consola serie).
2. Si el kernel trae `mac80211_hwsim` (radios WiFi virtuales): copia
   `guest/test-hotspot.sh` al huésped y ejecútalo con sudo — levanta el hotspot real de
   HomeFlix en `wlan0`, se conecta desde `wlan1` haciendo de "teléfono" y prueba el portal
   cautivo completo (`/api/networks`, redirect de `generate_204`).

La prueba de portal más cómoda durante el desarrollo sigue siendo el **modo mock en el
host** (sin emulación): `HOMEFLIX_PORTAL_MOCK=1 node portal/src/index.js` → http://localhost:8090.

## Qué esperar (y limitaciones)

| Aspecto | Detalle |
|---|---|
| Velocidad | Emulación TCG (sin KVM al ser ARM sobre x86): todo va ~10× más lento. El primer arranque tarda varios minutos; el `apt-get install` de `05-install-homeflix.sh` puede tardar **15-40 min**. En una Raspberry real es mucho más rápido. |
| Máquina | `raspi3b`: 4 núcleos, 1 GiB RAM fijo (límite de la placa emulada). Suficiente para direct-play y remux; la transcodificación será lenta pero funcional. |
| Red | Adaptador USB (`usb-net`) con NAT de QEMU: la Pi ve "ethernet con cable", por eso arranca en modo normal. `hostfwd`: 8080→80 y 2222→22. |
| USB | El pendrive virtual aparece como `/dev/sda1` (FAT32, etiqueta USB1) y dispara el automontaje udev de HomeFlix igual que uno real. |
| WiFi | No existe en QEMU; ver sección de hotspot arriba. La validación 100 % real del hotspot requiere la Raspberry física. |
| Reinicios | QEMU corre con `-no-reboot`: un `reboot` del huésped termina QEMU; vuelve a lanzar `./04-run.sh` (la SD conserva el estado). |
| Primer arranque | El `init_resize` de RPi OS no funciona bajo QEMU, así que `05-install-homeflix.sh` expande la raíz a los 4 GiB de la SD por SSH (sfdisk + resize2fs en caliente) antes de instalar. |

## Archivos

- `env.sh` — configuración compartida (URLs, puertos, credenciales, helpers)
- `00-check.sh` … `06-test.sh` — pipeline numerado descrito arriba
- `guest/test-hotspot.sh` — prueba opcional del hotspot con WiFi virtual, dentro del huésped
- `cache/` — descargas reutilizables · `work/` — SD/USB virtuales y logs (regenerables)
