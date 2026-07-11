# HomeFlix — servidor

Backend Node.js de HomeFlix: sirve la app web (`../web`), expone la API REST
(`/api/*`), escanea los discos con `ffprobe` y reproduce con direct-play,
remux o transcodificación (`ffmpeg`).

## Requisitos

- Node.js ≥ 18
- `ffmpeg` y `ffprobe` en el `PATH`

## Modo desarrollo

```bash
cd server
npm install

HOMEFLIX_PORT=8080 \
HOMEFLIX_MEDIA="$HOME/homeflix-media" \
HOMEFLIX_DATA="$HOME/.homeflix-data" \
npm start
```

Abre `http://localhost:8080`. Estructura esperada dentro de la carpeta
multimedia (cada subcarpeta equivale a un disco USB; también puedes poner las
carpetas de categorías directamente en la raíz):

```
homeflix-media/
└── USB1/
    ├── Películas/Mi Película (2020).mkv
    ├── Series/Mi Serie/Temporada 1/Mi Serie S01E01.mkv
    └── Videos/vacaciones.mp4
```

## Variables de entorno

| Variable | Descripción | Por defecto |
|---|---|---|
| `HOMEFLIX_PORT` | Puerto HTTP | `80` (o el de la config) |
| `HOMEFLIX_MEDIA` | Raíces multimedia, separadas por `:` | `/media/homeflix` |
| `HOMEFLIX_DATA` | Directorio de datos (índice, perfiles, miniaturas) | `/var/lib/homeflix` |
| `HOMEFLIX_CONFIG` | Ruta del `config.json` | `/etc/homeflix/config.json` |

En producción (Raspberry Pi) el servicio systemd `homeflix.service` ejecuta
`node src/index.js` directamente (`/usr/bin/node /opt/homeflix/server/src/index.js`)
con la configuración de `/etc/homeflix/config.json`.
