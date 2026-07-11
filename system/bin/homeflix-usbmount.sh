#!/bin/bash
# homeflix-usbmount.sh - Mount/unmount USB media partitions under /media/homeflix.
#
# Usage: homeflix-usbmount.sh add|remove <kernel-device>   (e.g. sda1)
#
# add:    mounts /dev/<dev> at /media/homeflix/<LABEL|UUID|dev> (label sanitized
#         to [A-Za-z0-9._-], name collisions resolved with -2, -3, ...).
#         Per-filesystem options: vfat/exfat/ntfs get uid/gid of the homeflix
#         user plus fmask=0133,dmask=0022; ntfs prefers the in-kernel ntfs3
#         driver with fallback to ntfs-3g (FUSE); everything else (ext4, ...)
#         mounts with default options. Falls back to read-only when a
#         read-write mount fails. The system (root) disk is never touched.
# remove: lazy-unmounts every mountpoint of the device and removes the
#         (now empty) directories.
#
# Invoked by homeflix-usbmount@.service, instantiated from the udev rule.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

MOUNT_BASE="/media/homeflix"
SERVICE_USER="homeflix"

log() { echo "homeflix-usbmount: $*"; }

usage() {
    echo "Uso: $(basename "$0") add|remove <dispositivo-kernel>  (ej: sda1)" >&2
    exit 2
}

[ $# -eq 2 ] || usage
ACTION="$1"
KDEV="$2"
DEV="/dev/$KDEV"

# Parent disk kernel name of a block device ("sda" for /dev/sda1);
# falls back to the device's own name when it has no parent.
disk_of() {
    local p
    p="$(lsblk -no PKNAME "$1" 2>/dev/null | head -n1 || true)"
    if [ -z "$p" ]; then
        p="$(basename "$1")"
    fi
    printf '%s' "$p"
}

# True when the device belongs to the same disk that holds the root filesystem.
is_root_disk() {
    local root_src dev_disk root_disk
    root_src="$(findmnt -n -o SOURCE / 2>/dev/null || true)"
    [ -n "$root_src" ] && [ -b "$root_src" ] || return 1
    dev_disk="$(disk_of "$1")"
    root_disk="$(disk_of "$root_src")"
    [ -n "$dev_disk" ] && [ "$dev_disk" = "$root_disk" ]
}

# True when a candidate mountpoint is unusable: something is already mounted
# there, or the directory exists and is not empty.
mp_busy() {
    local d="$1"
    if findmnt -n -M "$d" >/dev/null 2>&1; then
        return 0
    fi
    if [ -d "$d" ] && [ -n "$(ls -A "$d" 2>/dev/null)" ]; then
        return 0
    fi
    return 1
}

do_add() {
    if [ ! -b "$DEV" ]; then
        log "$DEV no existe; nada que montar"
        exit 0
    fi

    if is_root_disk "$DEV"; then
        log "$DEV pertenece al disco del sistema; ignorado"
        exit 0
    fi

    if findmnt -n -S "$DEV" >/dev/null 2>&1; then
        log "$DEV ya está montado"
        exit 0
    fi

    local fs_type fs_label fs_uuid
    fs_type="$(blkid -o value -s TYPE "$DEV" 2>/dev/null || true)"
    fs_label="$(blkid -o value -s LABEL "$DEV" 2>/dev/null || true)"
    fs_uuid="$(blkid -o value -s UUID "$DEV" 2>/dev/null || true)"

    if [ -z "$fs_type" ]; then
        log "$DEV no tiene un sistema de archivos reconocible; ignorado"
        exit 0
    fi

    # Sanitize the label to [A-Za-z0-9._-]; fall back to UUID, then to the
    # kernel device name.
    local name
    name="$(printf '%s' "$fs_label" | tr -c 'A-Za-z0-9._-' '_')"
    case "$name" in
        ''|'.'|'..') name="" ;;
    esac
    if [ -z "$name" ]; then
        name="${fs_uuid:-$KDEV}"
    fi

    mkdir -p "$MOUNT_BASE"

    # Resolve name collisions with -2, -3, ...
    local target="$MOUNT_BASE/$name"
    if mp_busy "$target"; then
        local n=2
        while mp_busy "$MOUNT_BASE/$name-$n"; do
            n=$((n + 1))
        done
        target="$MOUNT_BASE/$name-$n"
    fi

    local uid gid
    uid="$(id -u "$SERVICE_USER" 2>/dev/null || echo 0)"
    gid="$(id -g "$SERVICE_USER" 2>/dev/null || echo 0)"
    local owner_opts="uid=$uid,gid=$gid,fmask=0133,dmask=0022"

    mkdir -p "$target"

    local mounted=false opts fst
    case "$fs_type" in
        vfat)
            # utf8=1 makes the kernel present accented long names (e.g. "Películas")
            # as UTF-8 instead of mangling them to "?", which the library scanner
            # needs to classify Spanish folder names correctly.
            for opts in "rw,utf8=1,$owner_opts" "ro,utf8=1,$owner_opts"; do
                if mount -t vfat -o "$opts" "$DEV" "$target"; then
                    mounted=true
                    break
                fi
            done
            ;;
        exfat)
            # exFAT keeps names in UTF-16; iocharset=utf8 decodes them to UTF-8.
            for opts in "rw,iocharset=utf8,$owner_opts" "rw,$owner_opts" \
                        "ro,iocharset=utf8,$owner_opts" "ro,$owner_opts"; do
                if mount -t exfat -o "$opts" "$DEV" "$target" 2>/dev/null; then
                    mounted=true
                    break
                fi
            done
            ;;
        ntfs)
            # Prefer the in-kernel ntfs3 driver; fall back to ntfs-3g (FUSE).
            for fst in ntfs3 ntfs-3g; do
                for opts in "rw,$owner_opts" "ro,$owner_opts"; do
                    if mount -t "$fst" -o "$opts" "$DEV" "$target" 2>/dev/null; then
                        mounted=true
                        break 2
                    fi
                done
            done
            ;;
        *)
            # ext4 and friends: plain mount, read-only fallback.
            for opts in rw ro; do
                if mount -o "$opts" "$DEV" "$target"; then
                    mounted=true
                    break
                fi
            done
            ;;
    esac

    if [ "$mounted" != "true" ]; then
        rmdir "$target" 2>/dev/null || true
        log "ERROR: no se pudo montar $DEV ($fs_type)"
        exit 1
    fi

    log "$DEV ($fs_type) montado en $target"
}

do_remove() {
    local targets
    targets="$(findmnt -n -o TARGET -S "$DEV" 2>/dev/null || true)"
    if [ -z "$targets" ]; then
        # The device node may already be gone; scan the mount table directly.
        targets="$(awk -v dev="$DEV" '$1 == dev { print $2 }' /proc/mounts 2>/dev/null || true)"
    fi

    if [ -z "$targets" ]; then
        log "$DEV no estaba montado"
        exit 0
    fi

    local mp
    while IFS= read -r mp; do
        [ -n "$mp" ] || continue
        case "$mp" in
            "$MOUNT_BASE"/*) ;;
            *)
                log "omitiendo $mp (fuera de $MOUNT_BASE)"
                continue
                ;;
        esac
        umount -l "$mp" 2>/dev/null || true
        rmdir "$mp" 2>/dev/null || true
        log "$DEV desmontado de $mp"
    done <<< "$targets"
}

case "$ACTION" in
    add)    do_add ;;
    remove) do_remove ;;
    *)      usage ;;
esac
