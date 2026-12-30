#!/usr/bin/env python3
"""Construye una vista ORGANIZADA de una carpeta de videos para RomeFlix, con enlaces
(no mueve ni toca los originales): duros si el origen está en el mismo disco,
simbólicos si está en otro (p. ej. un disco externo).

    <STAGE>/Movies/<pelicula>.ext        -> archivo original
    <STAGE>/Shows/<Serie>/<episodio>.ext -> archivo original

Clasifica por el nombre: SxxExx/1x02 => episodio de serie; el resto => película.
RomeFlix categoriza por estas carpetas (Movies=Películas, Shows=Series).
Sincroniza de forma incremental. Sale con código 3, sin tocar la vista, si el
origen no está disponible (disco desconectado o sin montar).

Uso: organize-media.py <carpeta_origen> <carpeta_destino>
"""
import os, re, sys

SRC = os.path.abspath(os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/Downloads"))
STAGE = os.path.abspath(os.path.expanduser(sys.argv[2] if len(sys.argv) > 2 else "~/.local/share/romeflix/media"))
EXTS = {".mkv", ".mp4", ".avi", ".mov", ".m4v", ".webm", ".ts", ".wmv", ".flv", ".mpg", ".mpeg"}
EP = re.compile(r"[Ss](\d{1,2})[\. _-]?[Ee](\d{1,3})|(?<![a-z0-9])(\d{1,2})x(\d{1,3})(?![0-9])")

def clean(s: str) -> str:
    s = re.sub(r"[._]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" -.")
    return s

# Ruido habitual en nombres de carpeta de descargas: idioma, calidad, grupo…
JUNK = re.compile(
    r"\b(audio\s+)?(latino|castellano|espa[nñ]ol|dual[\s-]*lat|dual|subtitulad[oa]s?)\b"
    r"|\btemporadas?\s*\d+(\s*(a|al|-)\s*\d+)?\b"
    r"|\bcompleta?s?\b|\bserie\b"
    r"|\b(1080p|720p|480p|2160p|4k|hd|bluray|brrip|webrip|web[\s-]*dl|hdtv|dvdrip|x26[45]|h\.?26[45]|xvid|aac|ac3)\b"
    r"|\[[^\]]*\]|\([^)]*\)",
    re.IGNORECASE,
)

def clean_series(name: str) -> str:
    """Nombre de serie legible a partir de una carpeta de descarga."""
    out = clean(JUNK.sub(" ", name))
    out = re.sub(r"\s*\d+\s*$", "", out)   # "Malcolm 6" -> "Malcolm" (carpeta de temporada)
    return clean(out)

def series_name(base: str, path: str):
    """Serie a la que pertenece el archivo, o None si no parece un episodio.

    El nombre sale del propio archivo ("Peaky.Blinders.S06E01…"), pero muchas
    descargas lo llevan SOLO en la carpeta y nombran los ficheros "01x01 - …":
    en ese caso se toma la primera carpeta bajo el origen, que es la que nombra
    la serie (las de dentro suelen ser temporadas).
    """
    m = EP.search(base)
    if not m:
        return None
    name = clean(base[:m.start()])
    if name:
        return name
    rel = os.path.relpath(path, SRC)
    parts = [p for p in rel.split(os.sep)[:-1] if p]
    for part in parts:                      # de fuera hacia dentro: la 1ª que sirva
        candidate = clean_series(part)
        if candidate:
            return candidate
    return "Serie"

# Multimedia personal que NO es cine ni series: respaldos/exportaciones de redes
# sociales (instagram-<usuario>-<fecha>-…, mensajes con audios y clips) y videos
# de WhatsApp. Solo se ignoran en la vista; los originales no se tocan.
SKIP_DIR = re.compile(r"^(instagram|facebook|whatsapp|tiktok)[-_ ]|^Instagram-DM-", re.IGNORECASE)
SKIP_FILE = re.compile(r"^WhatsApp (Video|Image|Audio)\b|^\d{12,}$", re.IGNORECASE)

# Origen no disponible (disco desconectado o sin montar): código 3 y la vista NO se
# toca, para que RomeFlix deje esos títulos "sin conexión" en vez de borrarlos con
# su progreso. El servidor reconoce el código 3 y lo registra como aviso.
if not os.path.isdir(SRC):
    print(f"Carpeta {SRC} no disponible (¿disco desconectado?): la vista se deja como está")
    sys.exit(3)

vids = []
for root, dirs, files in os.walk(SRC):
    # Ni carpetas ocultas (.Trash, .cache…) ni la propia vista, aunque esté dentro
    # del origen (se enlazaría a sí misma).
    dirs[:] = [d for d in dirs
               if not d.startswith(".") and not SKIP_DIR.search(d) and os.path.join(root, d) != STAGE]
    for f in files:
        if SKIP_FILE.search(os.path.splitext(f)[0]):
            continue
        if os.path.splitext(f)[1].lower() in EXTS:
            vids.append(os.path.join(root, f))

movies = shows = 0
series_seen = {}
plan = {}  # ruta dentro de la vista -> archivo original
for v in sorted(vids):
    base = os.path.splitext(os.path.basename(v))[0]
    sn = series_name(base, v)
    if sn:
        rel = os.path.join("Shows", sn, os.path.basename(v))
        series_seen[sn] = series_seen.get(sn, 0) + 1
        shows += 1
    else:
        rel = os.path.join("Movies", os.path.basename(v))
        movies += 1
    plan.setdefault(rel, v)  # mismo nombre dos veces: gana el primero (orden alfabético)

# La vista recuerda de qué carpeta viene. Una carpeta en OTRO disco que de pronto
# está vacía es casi siempre un punto de montaje sin el disco puesto: si es la misma
# carpeta de la última vez, se trata como desconectada (código 3). Si la carpeta
# cambió (se eligió otra en Ajustes), sí se sincroniza aunque esté vacía.
MARKER = os.path.join(STAGE, ".romeflix-source")
try:
    with open(MARKER, encoding="utf-8") as fh:
        previous_src = fh.read().strip()
except OSError:
    previous_src = None
os.makedirs(STAGE, exist_ok=True)
if not plan and previous_src == SRC and os.stat(SRC).st_dev != os.stat(STAGE).st_dev:
    print(f"Carpeta {SRC} sin videos y en otro disco (¿sin montar?): la vista se deja como está")
    sys.exit(3)

# Sincronizar la vista con el plan SIN reconstruirla desde cero (el servidor la
# resincroniza en cada "Volver a escanear"): solo se crean los enlaces que faltan y
# se quitan los que sobran. Así un video que alguien está viendo nunca desaparece
# ni un instante, y el escáner no ve carpetas vacías a medio rehacer.
added = removed = 0
for rel, src in plan.items():
    link = os.path.join(STAGE, rel)
    if os.path.lexists(link):
        try:
            if os.path.samefile(link, src):
                continue
        except OSError:
            pass
        os.remove(link)  # apunta a otro archivo o está roto: se rehace
    os.makedirs(os.path.dirname(link), exist_ok=True)
    # Hardlink (mismo inodo, sin copiar datos, aparece como archivo regular para el
    # scanner). Si el origen está en otro sistema de archivos, cae a symlink.
    try:
        os.link(src, link)
    except OSError:
        os.symlink(src, link)
    added += 1

# Lo que ya no está en el origen se quita de la vista (solo enlaces; los originales
# no se tocan), y también las carpetas de serie que queden vacías.
for sub in ("Movies", "Shows"):
    top = os.path.join(STAGE, sub)
    os.makedirs(top, exist_ok=True)
    for root, dirs, files in os.walk(top, topdown=False):
        for f in files:
            path = os.path.join(root, f)
            if os.path.relpath(path, STAGE) not in plan:
                os.remove(path)
                removed += 1
        if root != top and not os.listdir(root):
            os.rmdir(root)

with open(MARKER, "w", encoding="utf-8") as fh:
    fh.write(SRC + "\n")

print(f"origen : {SRC}")
print(f"destino: {STAGE}")
print(f"peliculas: {movies}   episodios de serie: {shows}   ({len(vids)} videos)   nuevos: {added}   quitados: {removed}")
print("series detectadas:")
for s, n in sorted(series_seen.items()):
    print(f"  - {s}  ({n} ep)")
