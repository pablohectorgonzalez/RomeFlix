#!/usr/bin/env bash
#
# RomeFlix OS image builder.
#
# Takes the official Raspberry Pi OS Lite (arm64, Bookworm) image, grows the
# root partition, installs RomeFlix plus all its runtime dependencies inside
# an (emulated) arm64 chroot and produces a ready-to-flash, compressed image:
#
#   OUT/romeflix-<version>.img.xz  (+ .sha256)
#
# Usage:  sudo ./build.sh
# See BUILD.md for host requirements and configuration details.
#
set -euo pipefail

# ---------------------------------------------------------------------------
# Configuration — every variable can be overridden from the environment,
# e.g.:  sudo RPI_OS_URL=... RPI_OS_SHA256=... ROMEFLIX_VERSION=1.1.0 ./build.sh
# ---------------------------------------------------------------------------
RPI_OS_URL="${RPI_OS_URL:-https://downloads.raspberrypi.com/raspios_lite_arm64/images/raspios_lite_arm64-2025-05-13/2025-05-13-raspios-bookworm-arm64-lite.img.xz}"
RPI_OS_SHA256="${RPI_OS_SHA256:-62d025b9bc7ca0e1facfec74ae56ac13978b6745c58177f081d39fbb8041ed45}"
ROMEFLIX_VERSION="${ROMEFLIX_VERSION:-1.0.0}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

# Working/output directories (default: inside image/, excluded from the rsync
# into the target rootfs).
WORK_DIR="${WORK_DIR:-${SCRIPT_DIR}/work}"
OUT="${OUT:-${SCRIPT_DIR}/out}"

# Default headless credentials (documented in BUILD.md; MUST be changed by
# the user after the first login).
DEFAULT_USER="romeflix"
DEFAULT_PASSWORD="romeflix"

# Extra space appended to the base image so the chroot install fits.
IMG_GROW="+2G"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
log()  { printf '[%s] %s\n'  "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
warn() { printf '[%s] AVISO: %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2; }
die()  { printf '[%s] ERROR: %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# Prerequisite checks
# ---------------------------------------------------------------------------
NEED_QEMU=0
QEMU_BIN=""

check_prereqs() {
    log "Comprobando prerrequisitos del host..."

    [[ ${EUID} -eq 0 ]] || die "Este script debe ejecutarse como root. Usa: sudo ./build.sh"

    local missing=() cmd
    for cmd in curl xz parted losetup resize2fs e2fsck mount umount mountpoint \
               rsync chroot truncate sha256sum openssl; do
        command -v "${cmd}" >/dev/null 2>&1 || missing+=("${cmd}")
    done
    if [[ ${#missing[@]} -gt 0 ]]; then
        die "Faltan comandos en el host: ${missing[*]}.
  En Debian/Ubuntu: sudo apt install qemu-user-static binfmt-support xz-utils parted e2fsprogs dosfstools curl rsync openssl
  En Fedora:        sudo dnf install qemu-user-static-aarch64 xz parted e2fsprogs dosfstools curl rsync openssl util-linux"
    fi

    local host_arch
    host_arch="$(uname -m)"
    if [[ "${host_arch}" == "aarch64" || "${host_arch}" == "arm64" ]]; then
        log "Host arm64 detectado: no se necesita emulación qemu."
    else
        NEED_QEMU=1
        QEMU_BIN="$(command -v qemu-aarch64-static || true)"
        if [[ -z "${QEMU_BIN}" && -x /usr/bin/qemu-aarch64-static ]]; then
            QEMU_BIN="/usr/bin/qemu-aarch64-static"
        fi
        [[ -n "${QEMU_BIN}" ]] || die "No se encontró 'qemu-aarch64-static', necesario para ejecutar binarios arm64 en este host (${host_arch}).
  En Debian/Ubuntu: sudo apt install qemu-user-static binfmt-support
  En Fedora:        sudo dnf install qemu-user-static-aarch64"

        if [[ ! -r /proc/sys/fs/binfmt_misc/qemu-aarch64 ]] || \
           ! grep -q '^enabled' /proc/sys/fs/binfmt_misc/qemu-aarch64 2>/dev/null; then
            die "El soporte binfmt para aarch64 no está activo (/proc/sys/fs/binfmt_misc/qemu-aarch64).
  Reinicia el registro binfmt con: sudo systemctl restart systemd-binfmt
  En Debian/Ubuntu asegúrate de tener instalados: qemu-user-static binfmt-support
  En Fedora basta con instalar:                   qemu-user-static-aarch64"
        fi
        log "Emulación qemu-aarch64 disponible: ${QEMU_BIN}"
    fi

    # The repository must be complete: this builder consumes the other
    # RomeFlix components (server, portal, web, system).
    local required=(
        server/package.json
        portal/package.json
        share/package.json
        web/index.html
        system/systemd/romeflix.service
        system/systemd/romeflix-mesh.service
        system/systemd/romeflix-portal.service
        system/systemd/romeflix-mode.service
        system/systemd/romeflix-watchdog.service
        system/systemd/romeflix-watchdog.timer
        system/systemd/romeflix-usbmount@.service
        system/udev/99-romeflix-usb.rules
        system/networkmanager/romeflix-captive.conf
        system/avahi/romeflix.service
        system/config/config.json
    )
    local missing_files=() path
    for path in "${required[@]}"; do
        [[ -f "${REPO_DIR}/${path}" ]] || missing_files+=("${path}")
    done
    if [[ ${#missing_files[@]} -gt 0 ]]; then
        die "Faltan archivos del repositorio RomeFlix necesarios para construir la imagen:
  ${missing_files[*]}
  Asegúrate de ejecutar el script desde una copia completa del repositorio."
    fi

    # Disk space sanity check (~8 GiB needed for download + raw image + xz).
    mkdir -p "${WORK_DIR}" "${OUT}"
    local avail_kb
    avail_kb="$(df --output=avail -k "${WORK_DIR}" | tail -n 1 | tr -d ' ')"
    if [[ "${avail_kb}" -lt $((8 * 1024 * 1024)) ]]; then
        warn "Hay menos de 8 GiB libres en ${WORK_DIR}; la construcción podría fallar por falta de espacio."
    fi

    log "Prerrequisitos correctos."
}

# ---------------------------------------------------------------------------
# Cleanup — guaranteed via trap, idempotent, tolerant to partial state.
# ---------------------------------------------------------------------------
LOOP_DEV=""
ROOTFS=""

unmount_all() {
    sync || true
    if [[ -n "${ROOTFS}" && -d "${ROOTFS}" ]]; then
        local mnt
        for mnt in "${ROOTFS}/dev/pts" "${ROOTFS}/dev" "${ROOTFS}/proc" \
                   "${ROOTFS}/sys" "${ROOTFS}/boot/firmware"; do
            if mountpoint -q "${mnt}" 2>/dev/null; then
                umount "${mnt}" 2>/dev/null || umount -l "${mnt}" 2>/dev/null || true
            fi
        done
        # Catch-all for anything still mounted below the rootfs.
        if mountpoint -q "${ROOTFS}" 2>/dev/null; then
            umount -R "${ROOTFS}" 2>/dev/null || umount -l "${ROOTFS}" 2>/dev/null || true
        fi
    fi
    if [[ -n "${LOOP_DEV}" ]] && losetup "${LOOP_DEV}" >/dev/null 2>&1; then
        losetup -d "${LOOP_DEV}" 2>/dev/null || true
    fi
    LOOP_DEV=""
}

cleanup() {
    local status=$?
    set +e
    unmount_all
    if [[ ${status} -ne 0 ]]; then
        printf '[%s] ERROR: la construcción terminó con errores (código %d). Los montajes y dispositivos loop han sido liberados.\n' \
            "$(date '+%Y-%m-%d %H:%M:%S')" "${status}" >&2
    fi
    exit "${status}"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# ---------------------------------------------------------------------------
# Step 1 — download (with cache) and verify the base image
# ---------------------------------------------------------------------------
IMG=""

download_base_image() {
    local cache="${WORK_DIR}/$(basename "${RPI_OS_URL}")"

    checksum_ok() {
        echo "${RPI_OS_SHA256}  ${cache}" | sha256sum -c --status - 2>/dev/null
    }

    if [[ -f "${cache}" ]] && checksum_ok; then
        log "Imagen base ya descargada y verificada (caché): ${cache}"
    else
        [[ -f "${cache}" ]] && warn "La caché existente no supera la verificación; se volverá a descargar."
        log "Descargando imagen base de Raspberry Pi OS Lite arm64..."
        log "  URL: ${RPI_OS_URL}"
        curl -fL --retry 3 --continue-at - -o "${cache}.part" "${RPI_OS_URL}" \
            || die "Fallo al descargar la imagen base. Comprueba tu conexión a internet o define RPI_OS_URL."
        mv "${cache}.part" "${cache}"
        log "Verificando suma SHA256..."
        checksum_ok || die "La suma SHA256 de la imagen descargada no coincide con RPI_OS_SHA256.
  Esperada: ${RPI_OS_SHA256}
  Si has cambiado RPI_OS_URL, actualiza también RPI_OS_SHA256."
        log "Suma SHA256 verificada correctamente."
    fi

    IMG="${WORK_DIR}/romeflix.img"
    log "Descomprimiendo imagen base en ${IMG} (esto puede tardar unos minutos)..."
    rm -f "${IMG}"
    xz -dc "${cache}" > "${IMG}"
    log "Imagen descomprimida ($(du -h "${IMG}" | cut -f1))."
}

# ---------------------------------------------------------------------------
# Step 2 — grow the image and its root partition/filesystem
# ---------------------------------------------------------------------------
grow_image() {
    log "Ampliando la imagen en ${IMG_GROW} para la instalación de RomeFlix..."
    truncate -s "${IMG_GROW}" "${IMG}"
    parted -s "${IMG}" resizepart 2 100%

    log "Asociando dispositivo loop..."
    LOOP_DEV="$(losetup --show -fP "${IMG}")"
    log "Dispositivo loop: ${LOOP_DEV}"

    # Partition nodes can take a moment to appear.
    local i
    for i in {1..10}; do
        [[ -b "${LOOP_DEV}p1" && -b "${LOOP_DEV}p2" ]] && break
        command -v partprobe >/dev/null 2>&1 && partprobe "${LOOP_DEV}" 2>/dev/null || true
        sleep 1
    done
    [[ -b "${LOOP_DEV}p1" && -b "${LOOP_DEV}p2" ]] \
        || die "No aparecieron las particiones ${LOOP_DEV}p1/${LOOP_DEV}p2. ¿Está cargado el módulo 'loop' con soporte de particiones?"

    log "Comprobando el sistema de archivos raíz (e2fsck)..."
    local rc=0
    set +e
    e2fsck -pf "${LOOP_DEV}p2"
    rc=$?
    set -e
    # e2fsck exit codes 1 and 2 mean "errors corrected", which is fine.
    [[ ${rc} -le 2 ]] || die "e2fsck falló sobre ${LOOP_DEV}p2 (código ${rc})."

    log "Expandiendo el sistema de archivos raíz (resize2fs)..."
    resize2fs "${LOOP_DEV}p2"
}

# ---------------------------------------------------------------------------
# Step 3 — mount everything and prepare the chroot
# ---------------------------------------------------------------------------
prepare_chroot() {
    ROOTFS="${WORK_DIR}/rootfs"
    mkdir -p "${ROOTFS}"

    log "Montando particiones en ${ROOTFS}..."
    mount "${LOOP_DEV}p2" "${ROOTFS}"
    mkdir -p "${ROOTFS}/boot/firmware"
    mount "${LOOP_DEV}p1" "${ROOTFS}/boot/firmware"

    log "Montando /dev, /proc y /sys dentro del chroot..."
    mount --bind /dev  "${ROOTFS}/dev"
    mount --bind /dev/pts "${ROOTFS}/dev/pts"
    mount -t proc  proc  "${ROOTFS}/proc"
    mount -t sysfs sysfs "${ROOTFS}/sys"

    if [[ ${NEED_QEMU} -eq 1 ]]; then
        log "Copiando ${QEMU_BIN} al chroot..."
        install -m 0755 "${QEMU_BIN}" "${ROOTFS}/usr/bin/qemu-aarch64-static"
    fi

    # Networking inside the chroot: use the host resolver, keep the original.
    if [[ -e "${ROOTFS}/etc/resolv.conf" || -L "${ROOTFS}/etc/resolv.conf" ]]; then
        mv "${ROOTFS}/etc/resolv.conf" "${ROOTFS}/etc/resolv.conf.romeflix-build"
    fi
    cp --dereference /etc/resolv.conf "${ROOTFS}/etc/resolv.conf"

    # Prevent services from starting inside the chroot during apt operations.
    cat > "${ROOTFS}/usr/sbin/policy-rc.d" <<'EOF'
#!/bin/sh
exit 101
EOF
    chmod 0755 "${ROOTFS}/usr/sbin/policy-rc.d"
}

# ---------------------------------------------------------------------------
# Step 4 — copy the RomeFlix repository and the system/ integration files
# ---------------------------------------------------------------------------
install_file() {
    # install_file <repo-relative-src> <rootfs-absolute-dst> [mode]
    local src="${REPO_DIR}/$1" dst="${ROOTFS}$2" mode="${3:-0644}"
    [[ -f "${src}" ]] || die "Falta el archivo requerido del repositorio: ${src}"
    install -D -m "${mode}" "${src}" "${dst}"
    log "  instalado: $1 -> $2"
}

copy_romeflix() {
    log "Copiando el repositorio RomeFlix a /opt/romeflix..."
    local rsync_excludes=(
        --exclude '.git'
        --exclude '.claude'
        --exclude '/image'
        --exclude '/docs'
        --exclude '/sample-media'
        --exclude '/emulation'
        --exclude '/.data'
        --exclude 'node_modules'
        --exclude '*.pid'
    )
    # Never copy the work/output dirs even if the user pointed them inside the repo.
    local d
    for d in "${WORK_DIR}" "${OUT}"; do
        case "${d}" in
            "${REPO_DIR}"/*) rsync_excludes+=(--exclude "/${d#"${REPO_DIR}"/}") ;;
        esac
    done
    mkdir -p "${ROOTFS}/opt/romeflix"
    rsync -a "${rsync_excludes[@]}" "${REPO_DIR}/" "${ROOTFS}/opt/romeflix/"

    if [[ -d "${ROOTFS}/opt/romeflix/system/bin" ]]; then
        find "${ROOTFS}/opt/romeflix/system/bin" -maxdepth 1 -name '*.sh' -type f \
            -exec chmod 0755 {} +
    fi
    if [[ -f "${ROOTFS}/opt/romeflix/install.sh" ]]; then
        chmod 0755 "${ROOTFS}/opt/romeflix/install.sh"
    fi

    log "Instalando archivos de integración del sistema..."
    local unit
    for unit in romeflix.service romeflix-mesh.service romeflix-portal.service romeflix-mode.service \
                romeflix-watchdog.service romeflix-watchdog.timer romeflix-usbmount@.service; do
        install_file "system/systemd/${unit}" "/etc/systemd/system/${unit}"
    done
    install_file "system/udev/99-romeflix-usb.rules"          "/etc/udev/rules.d/99-romeflix-usb.rules"
    install_file "system/networkmanager/romeflix-captive.conf" "/etc/NetworkManager/dnsmasq-shared.d/romeflix-captive.conf"
    install_file "system/avahi/romeflix.service"               "/etc/avahi/services/romeflix.service"
    install_file "system/config/config.json"                   "/etc/romeflix/config.json"

    mkdir -p "${ROOTFS}/var/lib/romeflix/mesh" "${ROOTFS}/media/romeflix"
}

# ---------------------------------------------------------------------------
# Step 5 — run the installation inside the arm64 chroot
# ---------------------------------------------------------------------------
run_chroot_setup() {
    log "Generando hash de contraseña por defecto (usuario '${DEFAULT_USER}')..."
    local password_hash
    password_hash="$(openssl passwd -6 "${DEFAULT_PASSWORD}")"

    log "Preparando script de instalación para el chroot..."
    # Quoted heredoc: nothing is expanded by the host shell. The password hash
    # is passed as an argument to avoid mangling the $6$...$... crypt format.
    cat > "${ROOTFS}/tmp/romeflix-chroot-setup.sh" <<'CHROOT_EOF'
#!/bin/bash
# Runs INSIDE the arm64 chroot. Argument 1: crypt(3) hash for the default user.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
export LC_ALL=C
export HOME=/root
PASSWORD_HASH="$1"

echo "[chroot] Actualizando índices de paquetes (apt-get update)..."
apt-get update

echo "[chroot] Instalando dependencias (nodejs, npm, ffmpeg, dnsmasq-base, avahi, exfat, ntfs)..."
apt-get install -y --no-install-recommends \
    nodejs npm ffmpeg dnsmasq-base avahi-daemon exfatprogs ntfs-3g

echo "[chroot] Configurando el usuario 'romeflix' (uid 1000, grupos video,render)..."
getent group video  >/dev/null || groupadd --system video
getent group render >/dev/null || groupadd --system render

# On first boot, userconf-pi renames the image's first user (uid 1000) to the
# name found in /boot/firmware/userconf.txt. Pre-creating a *different*
# account called 'romeflix' would make that rename fail (usermod -l refuses
# names already in use) and break the headless first boot. Instead, rename
# the stock first user to 'romeflix' right here: userconf-pi then takes its
# "same name" branch and only (re)applies the password.
first_user="$(getent passwd 1000 | cut -d: -f1 || true)"
if id -u romeflix >/dev/null 2>&1; then
    echo "[chroot] El usuario 'romeflix' ya existe."
elif [[ -n "${first_user}" ]]; then
    usermod -l romeflix "${first_user}"
    if getent group "${first_user}" >/dev/null; then
        groupmod -n romeflix "${first_user}"
    fi
    usermod -m -d /home/romeflix romeflix
    # Fix first-boot helpers that still reference the old user name
    # (same replacements userconf-pi performs when it renames the user).
    if [[ -f /etc/sudoers.d/010_pi-nopasswd ]]; then
        sed -i "s/^${first_user} /romeflix /" /etc/sudoers.d/010_pi-nopasswd
    fi
    if [[ -f /etc/systemd/system/getty@tty1.service.d/autologin.conf ]]; then
        sed -i "s|--autologin [^ ]*|--autologin romeflix|" \
            /etc/systemd/system/getty@tty1.service.d/autologin.conf
    fi
else
    useradd --uid 1000 --user-group --create-home --shell /bin/bash romeflix
fi
# video/render give access to the hardware encoder (/dev/video*, /dev/dri).
usermod -aG video,render romeflix
# Administrative access over SSH for the default user.
getent group sudo >/dev/null && usermod -aG sudo romeflix
echo "romeflix:${PASSWORD_HASH}" | chpasswd -e

chown -R romeflix:romeflix /var/lib/romeflix

echo "[chroot] Instalando dependencias Node del servidor, el portal y la malla..."
for pkg in server portal share; do
    cd "/opt/romeflix/${pkg}"
    if [[ -f package-lock.json ]]; then
        npm ci --omit=dev --no-audit --no-fund
    else
        echo "[chroot] AVISO: ${pkg}/package-lock.json no existe; usando 'npm install' en su lugar."
        npm install --omit=dev --no-audit --no-fund
    fi
done
cd /

echo "[chroot] Activando servicios de arranque..."
systemctl enable romeflix-mode.service romeflix-mesh.service romeflix-watchdog.timer avahi-daemon ssh

echo "[chroot] Configurando hostname 'romeflix'..."
echo romeflix > /etc/hostname
if grep -qE '^127\.0\.1\.1[[:space:]]' /etc/hosts; then
    sed -i 's/^127\.0\.1\.1[[:space:]].*/127.0.1.1\tromeflix/' /etc/hosts
else
    printf '127.0.1.1\tromeflix\n' >> /etc/hosts
fi

echo "[chroot] Limpiando cachés de apt y npm..."
apt-get clean
rm -rf /var/lib/apt/lists/*
npm cache clean --force >/dev/null 2>&1 || true
rm -rf /root/.npm

echo "[chroot] Instalación dentro del chroot completada."
CHROOT_EOF
    chmod 0755 "${ROOTFS}/tmp/romeflix-chroot-setup.sh"

    log "Ejecutando instalación dentro del chroot arm64 (apt + npm; puede tardar bastante)..."
    chroot "${ROOTFS}" /bin/bash /tmp/romeflix-chroot-setup.sh "${password_hash}" \
        || die "La instalación dentro del chroot falló. Revisa los mensajes anteriores."
    rm -f "${ROOTFS}/tmp/romeflix-chroot-setup.sh"

    # Headless first boot: Raspberry Pi OS reads userconf.txt from the boot
    # partition and applies <user>:<crypted-password>. Because the uid-1000
    # user inside the image is already called 'romeflix' (see chroot setup),
    # userconf-pi skips the rename and only applies the password, so the
    # first boot stays clean and headless. The default password is 'romeflix'
    # and must be changed after the first login (see BUILD.md).
    log "Escribiendo userconf.txt en la partición de arranque (usuario por defecto '${DEFAULT_USER}')..."
    printf '%s:%s\n' "${DEFAULT_USER}" "${password_hash}" > "${ROOTFS}/boot/firmware/userconf.txt"
}

# ---------------------------------------------------------------------------
# Step 6 — final image cleanup (outside the chroot)
# ---------------------------------------------------------------------------
finalize_rootfs() {
    log "Limpieza final de la imagen..."

    rm -f "${ROOTFS}/usr/sbin/policy-rc.d"

    if [[ ${NEED_QEMU} -eq 1 ]]; then
        rm -f "${ROOTFS}/usr/bin/qemu-aarch64-static"
    fi

    # Restore the resolv.conf shipped by the base image.
    rm -f "${ROOTFS}/etc/resolv.conf"
    if [[ -e "${ROOTFS}/etc/resolv.conf.romeflix-build" || -L "${ROOTFS}/etc/resolv.conf.romeflix-build" ]]; then
        mv "${ROOTFS}/etc/resolv.conf.romeflix-build" "${ROOTFS}/etc/resolv.conf"
    fi

    # Empty logs and temp files; reset machine-id so each flash is unique.
    find "${ROOTFS}/var/log" -type f -exec truncate -s 0 {} + 2>/dev/null || true
    rm -rf "${ROOTFS}/tmp/"* "${ROOTFS}/var/tmp/"* 2>/dev/null || true
    if [[ -f "${ROOTFS}/etc/machine-id" ]]; then
        truncate -s 0 "${ROOTFS}/etc/machine-id"
    fi
    if [[ -f "${ROOTFS}/var/lib/dbus/machine-id" && ! -L "${ROOTFS}/var/lib/dbus/machine-id" ]]; then
        rm -f "${ROOTFS}/var/lib/dbus/machine-id"
    fi

    # NOTE: cmdline.txt is intentionally left untouched so the stock
    # first-boot filesystem auto-resize of Raspberry Pi OS keeps working.
}

# ---------------------------------------------------------------------------
# Step 7 — unmount, compress, checksum
# ---------------------------------------------------------------------------
package_image() {
    log "Desmontando la imagen..."
    unmount_all

    local out_img="${OUT}/romeflix-${ROMEFLIX_VERSION}.img.xz"
    log "Comprimiendo con xz (todos los núcleos, nivel 6); esto puede tardar varios minutos..."
    xz -T0 -6 -c "${IMG}" > "${out_img}"

    log "Generando suma SHA256 del resultado..."
    ( cd "${OUT}" && sha256sum "$(basename "${out_img}")" > "$(basename "${out_img}").sha256" )

    rm -f "${IMG}"

    log "=============================================================="
    log "Imagen construida correctamente:"
    log "  ${out_img}  ($(du -h "${out_img}" | cut -f1))"
    log "  ${out_img}.sha256"
    log ""
    log "Usuario por defecto: ${DEFAULT_USER}  /  Contraseña: ${DEFAULT_PASSWORD}"
    log "IMPORTANTE: cambia la contraseña tras el primer inicio de sesión (comando 'passwd')."
    log "Consulta image/BUILD.md para flashear la imagen y para el primer arranque."
    log "=============================================================="
}

# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
main() {
    log "RomeFlix — constructor de imagen OS (versión ${ROMEFLIX_VERSION})"
    log "Repositorio: ${REPO_DIR}"
    log "Directorio de trabajo: ${WORK_DIR}"
    log "Directorio de salida:  ${OUT}"

    check_prereqs
    download_base_image
    grow_image
    prepare_chroot
    copy_romeflix
    run_chroot_setup
    finalize_rootfs
    package_image
}

main "$@"
