# RomeFlix — servidor

Backend Node.js de RomeFlix: sirve la app web (`../web`), expone la API REST
(`/api/*`), escanea los discos con `ffprobe` y reproduce con direct-play,
remux o transcodificación (`ffmpeg`).

## Requisitos

- Node.js ≥ 18
- `ffmpeg` y `ffprobe` en el `PATH`

## Modo desarrollo

```bash
cd server
npm install

ROMEFLIX_PORT=8080 \
ROMEFLIX_MEDIA="$HOME/romeflix-media" \
ROMEFLIX_DATA="$HOME/.romeflix-data" \
npm start
```

Abre `http://localhost:8080`. Estructura esperada dentro de la carpeta
multimedia (cada subcarpeta equivale a un disco USB; también puedes poner las
carpetas de categorías directamente en la raíz):

```
romeflix-media/
└── USB1/
    ├── Películas/Mi Película (2020).mkv
    ├── Series/Mi Serie/Temporada 1/Mi Serie S01E01.mkv
    └── Videos/vacaciones.mp4
```

## Variables de entorno

| Variable | Descripción | Por defecto |
|---|---|---|
| `ROMEFLIX_PORT` | Puerto HTTP | `80` (o el de la config) |
| `ROMEFLIX_MEDIA` | Raíces multimedia, separadas por `:` | `/media/romeflix` |
| `ROMEFLIX_DATA` | Directorio de datos (índice, perfiles, miniaturas) | `/var/lib/romeflix` |
| `ROMEFLIX_CONFIG` | Ruta del `config.json` | `/etc/romeflix/config.json` |

En producción (Raspberry Pi) el servicio systemd `romeflix.service` ejecuta
`node src/index.js` directamente (`/usr/bin/node /opt/romeflix/server/src/index.js`)
con la configuración de `/etc/romeflix/config.json`.
