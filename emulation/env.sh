# Shared configuration for the HomeFlix emulation harness. Sourced by every script.
# Everything here runs WITHOUT root: partitions are manipulated with mtools/parted
# on plain files, and QEMU runs as a regular user.

EMU_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(dirname "$EMU_DIR")"
CACHE_DIR="$EMU_DIR/cache"
WORK_DIR="$EMU_DIR/work"

# Base image: same release that image/build.sh uses.
BASE_URL="${RPI_OS_URL:-https://downloads.raspberrypi.com/raspios_lite_arm64/images/raspios_lite_arm64-2025-05-13/2025-05-13-raspios-bookworm-arm64-lite.img.xz}"
BASE_SHA256="${RPI_OS_SHA256:-62d025b9bc7ca0e1facfec74ae56ac13978b6745c58177f081d39fbb8041ed45}"
BASE_XZ="$CACHE_DIR/$(basename "$BASE_URL")"
BASE_IMG="$CACHE_DIR/$(basename "$BASE_URL" .xz)"

# Working SD image booted by QEMU (padded to a power of 2 as the raspi3b machine requires).
SD_IMG="$WORK_DIR/pi-emu.img"
SD_SIZE=4G

# Virtual USB stick with the family media + a tarball of this repo.
USB_IMG="$WORK_DIR/usb-media.img"
USB_SIZE_MB=512
USB_PART_OFFSET=1048576   # 1 MiB — classic first-partition offset

# Kernel/DTB extracted from the image's boot partition (QEMU raspi3b needs them directly).
KERNEL="$WORK_DIR/kernel8.img"
DTB="$WORK_DIR/bcm2710-rpi-3-b.dtb"

# Guest access
SSH_PORT=2222      # host port → guest 22
HTTP_PORT=8080     # host port → guest 80 (HomeFlix / portal)
GUEST_USER=admin   # created via userconf.txt on first boot
GUEST_PASS=homeflix

# Flag files
RESIZED_FLAG="$WORK_DIR/.rootfs-resized"

msg()  { printf '\033[1;36m[emu]\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m[emu] ERROR:\033[0m %s\n' "$*" >&2; exit 1; }

require() {
  local missing=()
  for c in "$@"; do command -v "$c" >/dev/null 2>&1 || missing+=("$c"); done
  [ ${#missing[@]} -eq 0 ] || die "faltan comandos: ${missing[*]} — ejecuta emulation/00-check.sh para ver qué instalar"
}

# Byte offset and size of partition N inside an image file (parted works on files as user).
part_offset() { parted -ms "$1" unit B print | awk -F: -v n="$2" '$1==n {gsub(/B/,"",$2); print $2}'; }
part_size()   { parted -ms "$1" unit B print | awk -F: -v n="$2" '$1==n {gsub(/B/,"",$4); print $4}'; }

guest_ssh() {
  sshpass -p "$GUEST_PASS" ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
    -o ConnectTimeout=10 -o LogLevel=ERROR -p "$SSH_PORT" "$GUEST_USER@localhost" "$@"
}
