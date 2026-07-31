#!/usr/bin/env python3
"""Construye una vista ORGANIZADA de una carpeta de descargas para RomeFlix, usando
enlaces simbólicos (no mueve ni toca los originales):

    <STAGE>/Movies/<pelicula>.ext        -> archivo original
    <STAGE>/Shows/<Serie>/<episodio>.ext -> archivo original

Clasifica por el nombre: SxxExx/1x02 => episodio de serie; el resto => película.
RomeFlix categoriza por estas carpetas (Movies=Películas, Shows=Series).

Uso: organize-media.py <carpeta_origen> <carpeta_destino>
"""
import os, re, sys, shutil

SRC = os.path.abspath(os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/Downloads"))
STAGE = os.path.abspath(os.path.expanduser(sys.argv[2] if len(sys.argv) > 2 else "~/.local/share/romeflix/media"))
EXTS = {".mkv", ".mp4", ".avi", ".mov", ".m4v", ".webm", ".ts", ".wmv", ".flv", ".mpg", ".mpeg"}
EP = re.compile(r"[Ss](\d{1,2})[\. _-]?[Ee](\d{1,3})|(?<![a-z0-9])(\d{1,2})x(\d{1,3})(?![0-9])")

def clean(s: str) -> str:
    s = re.sub(r"[._]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip(" -.")
    return s

def series_name(base: str):
    m = EP.search(base)
    if not m:
        return None
    name = clean(base[:m.start()])
    return name or "Serie"

# Reconstruir el destino desde cero (solo enlaces; seguro de borrar).
for sub in ("Movies", "Shows"):
    d = os.path.join(STAGE, sub)
    if os.path.isdir(d):
        shutil.rmtree(d)
    os.makedirs(d, exist_ok=True)

vids = []
for root, _, files in os.walk(SRC):
    for f in files:
        if os.path.splitext(f)[1].lower() in EXTS:
            vids.append(os.path.join(root, f))

movies = shows = 0
series_seen = {}
for v in sorted(vids):
    base = os.path.splitext(os.path.basename(v))[0]
    sn = series_name(base)
    if sn:
        d = os.path.join(STAGE, "Shows", sn)
        os.makedirs(d, exist_ok=True)
        series_seen[sn] = series_seen.get(sn, 0) + 1
        shows += 1
    else:
        d = os.path.join(STAGE, "Movies")
        movies += 1
    link = os.path.join(d, os.path.basename(v))
    if not os.path.lexists(link):
        # Hardlink (mismo inodo, sin copiar datos, aparece como archivo regular para el
        # scanner). Si el origen está en otro sistema de archivos, cae a symlink.
        try:
            os.link(v, link)
        except OSError:
            os.symlink(v, link)

print(f"origen : {SRC}")
print(f"destino: {STAGE}")
print(f"peliculas: {movies}   episodios de serie: {shows}   ({len(vids)} videos)")
print("series detectadas:")
for s, n in sorted(series_seen.items()):
    print(f"  - {s}  ({n} ep)")
