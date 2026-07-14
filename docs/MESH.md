# RomeFlix Mesh — Contrato del componente de streaming descentralizado (v1)

Aplicación **independiente** que convierte cada instalación de RomeFlix en un **nodo** de una
red P2P (BitTorrent). Permite compartir tu propia biblioteca (videos caseros/familiares) con
otros nodos de confianza y reproducir la de ellos, **sin servidor central**. Este documento es
vinculante y extiende [CONTRACT.md](CONTRACT.md).

## Principios y modelo de confianza

- **Uso legítimo:** compartir contenido **propio** (videos familiares, caseros, material del
  que tienes derechos) entre nodos que **te invitas mutuamente**. NO hay búsqueda pública ni
  índice de torrents de terceros; solo se ve el catálogo de nodos cuyo código de invitación
  añadiste explícitamente. La UI debe recordar esto ("Comparte solo contenido tuyo").
- **Confianza explícita:** añadir el código de un nodo = confiar en su catálogo. Los catálogos
  van **firmados** (ed25519); se verifica la firma con la clave pública del código de invitación,
  no con lo que devuelva la red.
- **Independiente:** corre como su propio servicio/proceso (`share/`), su propio puerto y sus
  propias dependencias. **No** contamina la regla "express única dependencia" del servidor
  RomeFlix: el servidor se integra con la malla solo por HTTP (usando `fetch` nativo de Node 18+).

## Motor P2P (peerflix + siembra)

- **Consumo/streaming:** **peerflix** es el motor primario (lo pidió el usuario). peerflix abre
  un magnet y expone un servidor HTTP con soporte Range que sirve el fichero mientras descarga.
- **Siembra (seed):** peerflix es solo cliente; para **originar** un torrent de un fichero local
  se usa `create-torrent` (magnet + .torrent) y un motor que verifique el fichero existente por
  hash y lo siembre. Orden de preferencia del motor de siembra, a decidir empíricamente por el
  builder instalando y probando en este Node: (1) `torrent-stream` (mismo ecosistema que peerflix)
  apuntando al fichero ya presente para hash-check + seed; (2) `webtorrent` (`client.seed`).
- **Regla de aceptación por encima de la elección de librería:** el builder DEBE terminar con el
  test e2e local en verde (`share/test/e2e.js`). Si peerflix o torrent-stream no instalan/ejecutan
  en este Node (p. ej. dependencias nativas como `utp-native`), el builder sustituye por
  **webtorrent** manteniendo **idéntico comportamiento externo y API**, y lo documenta en
  `share/README.md` (sección "Motor"). El contrato define comportamiento, no la librería.
- **DHT / descubrimiento de "último catálogo":** se usa BEP44 (ítems mutables del DHT,
  `bittorrent-dht` `put`/`get`) firmados con la clave del nodo para publicar el infoHash del
  catálogo vigente bajo la clave pública. Con degradación elegante: si BEP44 no resuelve, se usa
  el `catalogInfoHash` incrustado en el código de invitación (instantánea de arranque).

## Identidad de nodo

- Al primer arranque genera un par de claves **ed25519** (`crypto` nativo). Privada en
  `<meshData>/node.key` (PEM, permisos 600). `nodeId = hex(clave pública raw de 32 bytes)`
  (64 hex); forma corta `node8 = nodeId[:8]`.
- Nombre del nodo: por defecto el hostname; editable. Se persiste en `<meshData>/node.json`
  `{ id, name, createdAt }`.

## Código corto de nodo (identificador único, visible en la web)

- **`code`** = 8 caracteres base32 Crockford (alfabeto `0123456789ABCDEFGHJKMNPQRSTVWXYZ`,
  sin I/L/O/U) de los primeros 40 bits de `sha256(pubkey)`. Estable, único por nodo, derivado
  (sin estado extra). Es el identificador que se muestra en la web (**Red / Malla → "Tu código
  RomeFlix"**) y se teclea en el móvil/TV. Se expone en `GET /api/mesh/identity` y `/api/status`.
- **Solo resuelve al nodo** (no lleva catálogo): el código → cita en el DHT de BitTorrent → ficha
  del nodo `{ pk, cat, name, tr }`; el resto (catálogo, media) sigue por magnets/infoHash (torrent).
- **Rendezvous (BEP44):** el nodo publica su ficha firmada bajo una clave ed25519 **derivada del
  código**: `seed = sha256("romeflix-mesh-code:" + code)` → keypair; target = `sha1(codePub)`.
  Quien teclea el código deriva el mismo `codePub`, hace `dht.get(sha1(codePub))`, obtiene la ficha
  y **verifica que `base32(sha256(ficha.pk))[:8] == code`** (enlace criptográfico código↔clave; sin
  esto se rechaza la ficha). Luego resuelve el catálogo con la `pk` real, como el flujo actual.
- **Seguridad:** 40 bits ⇒ preimagen ~2^40 (aceptable para uso familiar; el código es un secreto
  compartido de baja entropía, no una credencial). Documentarlo en la UI.
- **Motor:** se mantiene **BitTorrent** (peerflix/jlibtorrent) para contenido; IPFS evaluado y
  descartado por peor ergonomía de streaming y soporte Android. El código largo `RFX1-` (abajo)
  queda como **respaldo interno** cuando el DHT no resuelve.

## Código de invitación (largo, respaldo)

- Contenido: `{ v:1, id, pk, name, cat, tr }` donde `pk` = clave pública raw en base64url,
  `cat` = infoHash del catálogo (40 hex, arranque), `tr` = lista de trackers embebidos.
- Serialización: `"RFX1-" + base64url(JSON)`. Forma enlace: `romeflix-mesh://<código>`.
- Parseo defensivo: validar prefijo, base64url, JSON, `pk` de 32 bytes, `cat` 40-hex, longitudes
  máximas. Entrada inválida → error claro, nunca excepción sin capturar.

## Catálogo (firmado)

Fichero `<meshData>/catalog.json`:
```json
{
  "catalog": {
    "v": 1,
    "node": { "id": "…", "name": "…" },
    "updatedAt": "2026-07-10T…Z",
    "items": [{
      "shareId": "<infoHash 40hex>",  "infoHash": "<idem>",  "magnet": "magnet:?xt=…",
      "title": "…", "type": "movie|episode|video", "year": 1998,
      "show": "…", "season": 1, "episode": 2, "category": "movies|shows|home|<col>",
      "name": "<nombre de fichero>", "length": 123456789,
      "duration": 5400.5, "width": 1920, "height": 1080,
      "container": "matroska", "vcodec": "h264", "acodec": "aac",
      "thumb": "data:image/jpeg;base64,…"   // miniatura pequeña opcional (≤16 KB)
    }]
  },
  "sig": "<base64url ed25519 sobre el JSON canónico de catalog>"
}
```
- Canonicalización para firmar/verificar: `JSON.stringify` con claves ordenadas
  (implementar un `canonicalJSON` estable). El catálogo se **siembra** como torrent
  (`create-torrent` del propio fichero) → `catalogInfoHash`.

## Origen de la biblioteca local

Share necesita la **ruta absoluta** de los ficheros para sembrar; la API de RomeFlix no las
expone a clientes por seguridad. Como Share es un companion **local y de confianza**, lee
directamente `library.json` de RomeFlix:
`meshConfig.romeflixLibrary` (default `/var/lib/romeflix/library.json`; en dev, override por env).
Solo puede sembrar ficheros que existan en esa biblioteca (nunca rutas arbitrarias del cliente).

## Configuración

- **Share** (`<meshData>/config` vía env, sin fichero propio obligatorio):
  `ROMEFLIX_MESH_PORT` (default 80**8100**), `ROMEFLIX_MESH_DATA` (default `/var/lib/romeflix/mesh`),
  `ROMEFLIX_MESH_LIBRARY` (default `/var/lib/romeflix/library.json`),
  `ROMEFLIX_MESH_CACHE` (default `<meshData>/cache`),
  `ROMEFLIX_MESH_CACHE_LIMIT` (bytes, default 8 GiB, con expulsión LRU),
  `ROMEFLIX_MESH_MAX_STREAMS` (peerflix simultáneos, default 3),
  `ROMEFLIX_MESH_BOOTSTRAP` (nodo bind, default `0.0.0.0`).
- **RomeFlix server** (añadir a `/etc/romeflix/config.json`):
  ```json
  "mesh": { "enabled": true, "url": "http://127.0.0.1:8100" }
  ```
  El servidor consulta esa URL; si no responde, la malla simplemente no aparece (degradación).

## API de Share (puerto 8100)

Errores: `{ "error": "…" }` + status. Todo texto de usuario en español.

| Endpoint | Descripción |
|---|---|
| `GET /api/status` | `{ nodeId, node8, name, sharingCount, peerCount, activeStreams, engine }` |
| `GET /api/identity` | `{ id, node8, name, inviteCode, link }` |
| `POST /api/identity {name}` | renombra el nodo, re-firma y re-siembra el catálogo |
| `GET /api/shares` | ítems locales compartidos: `[{ shareId, title, type, category, length, seeding, peers }]` |
| `POST /api/shares {itemId}` | comparte un ítem de la biblioteca RomeFlix (por su id); crea torrent, siembra, actualiza catálogo. `202` |
| `POST /api/shares/bulk {category}` | comparte toda una categoría (o `"all"`) |
| `DELETE /api/shares/:shareId` | deja de compartir (para el seed, actualiza catálogo) |
| `GET /api/peers` | `[{ id, node8, name, itemCount, lastSyncAt, online }]` |
| `POST /api/peers {code}` | añade un nodo por código de invitación; resuelve y verifica su catálogo. `201` |
| `DELETE /api/peers/:node8` | elimina el nodo suscrito |
| `POST /api/peers/:node8/refresh` | re-resuelve el catálogo (BEP44 → fallback) |
| `GET /api/mesh/catalog` | **agregado** de ítems remotos de todos los nodos, listo para RomeFlix: `{ items: [{ id:"mesh:<node8>:<shareId>", node8, nodeName, title, type, year, show, season, episode, duration, width, height, length, hasThumb }] }` |
| `GET /api/mesh/item/:node8/:shareId` | metadata completa de un ítem remoto |
| `GET /api/mesh/stream/:node8/:shareId` | inicia (si hace falta) el peerflix del magnet y hace **stream** con soporte Range; header `X-RomeFlix-Mode: mesh` |
| `GET /api/mesh/thumb/:node8/:shareId.jpg` | miniatura del catálogo (si la trae) o 302 a placeholder |

- **Ciclo de vida del consumo:** peerflix se arranca **bajo demanda** al primer `/stream`, se
  reutiliza mientras haya actividad, y se detiene tras `idleTimeout` (default 5 min) sin lectores.
  Respetar `ROMEFLIX_MESH_MAX_STREAMS` (503 si se supera). Al parar: destruir engine, no dejar
  procesos ni descriptores colgados. La caché se limita por `CACHE_LIMIT` con expulsión LRU.
- **Seguridad del consumo:** confinar toda escritura a `cache/` (rechazar rutas de torrent con
  `..`/absolutas/traversal); validar `node8` (`^[a-f0-9]{8}$`) y `shareId` (`^[a-f0-9]{40}$`);
  validar magnets antes de pasarlos a peerflix (execFile/spawn con args en array si se usa CLI,
  jamás shell).

## Integración con el servidor RomeFlix (`server/`, solo express + fetch)

Nuevo módulo `server/src/mesh.js` (cliente HTTP hacia Share, con timeout corto y caché de ~10 s):

- `GET /api/library`: si `config.mesh.enabled` y Share responde con ítems, añadir **al final**
  una fila `{ key:"mesh", title:"Compartido en la red", items:[ItemSummary…] }`. Los ítems mesh
  llevan `id:"mesh:<node8>:<shareId>"`, `type`, y un campo extra `nodeName`. Nunca romper
  `/api/library` si Share está caído (try/catch, fila omitida).
- `GET /api/items/:id`: si el id casa `^mesh:[a-f0-9]{8}:[a-f0-9]{40}$`, delega en Share
  (`/api/mesh/item/...`).
- `GET /api/stream/:id`: para ids mesh, **proxy** del stream de Share preservando `Range`,
  `Content-Range`, status 206/200/416 y `Content-Type`; fijar `X-RomeFlix-Mode: mesh`. Matar el
  proxy si el cliente cierra. **Sin SSRF:** la URL destino se construye SOLO desde `config.mesh.url`
  + ids validados, nunca desde parámetros del cliente.
- `GET /api/thumb/:id.jpg` (y poster): para ids mesh, proxy de la miniatura de Share.
- **Proxy de gestión** para que la web administre la malla desde RomeFlix:
  `('/api/mesh/*')` (identity, shares, peers, status) → reenviar a Share. Validar métodos/rutas
  permitidas (allowlist), no un proxy abierto.
- `config.js`: default `mesh:{ enabled:true, url:"http://127.0.0.1:8100" }`; override por
  `ROMEFLIX_MESH_URL` / `ROMEFLIX_MESH_ENABLED`.
- Mantener `express` como única dependencia de runtime del servidor.

## Integración con la web (`web/`)

- La fila "Compartido en la red" se renderiza con el mismo componente de fila (ya es genérico).
  Las tarjetas mesh muestran una insignia con el nombre del nodo origen.
- **Reproductor:** el modo `mesh` se comporta como direct/remux con posible **buffering P2P**:
  usar `<video>` con Range real (peerflix lo soporta); línea de tiempo nativa con `duration` del
  catálogo; mostrar indicador "Cargando de la red…" cuando el buffer se agote. El selector de
  calidad no aplica a mesh.
- **Nueva pantalla `#/mesh` "Red / Malla"** (accesible desde Ajustes):
  1. **Tu nodo:** nombre editable, **código de invitación** copiable (+ enlace `romeflix-mesh://`),
     con aviso "Comparte solo contenido tuyo".
  2. **Compartir:** lista de tu biblioteca con interruptor por ítem + botón "compartir toda una
     categoría"; muestra estado de siembra (nº de pares).
  3. **Nodos:** campo para pegar un código de invitación + botón añadir; lista de nodos suscritos
     con nombre, nº de títulos, último sync, botón refrescar y eliminar.
  Todo vía los endpoints `/api/mesh/*` proxied por el servidor RomeFlix (misma-origen).
- Estados vacíos amables ("Aún no compartes nada", "Añade el código de un familiar para ver su
  biblioteca"). Sin dependencias ni CDNs (regla del contrato base).

## Integración de sistema (`system/`, `install.sh`, `image/`)

- Nueva unit `system/systemd/romeflix-mesh.service`: `node /opt/romeflix/share/src/index.js`,
  `User=romeflix` (grupos ya incluyen acceso a media y a `/var/lib/romeflix`), `After=network.target`,
  `Wants=romeflix.service`, `Restart=on-failure`. Puertos altos (8100) → no requiere capacidad
  extra. Hardening análogo a `romeflix.service` con `ReadWritePaths=/var/lib/romeflix`.
- `install.sh` e `image/build.sh`: `npm ci --omit=dev` también en `share/`; instalar y
  `systemctl enable romeflix-mesh.service`; añadir el bloque `mesh` a la config por defecto;
  crear `/var/lib/romeflix/mesh` (owner romeflix). `--uninstall` también lo revierte.
- Rsync ya excluye lo pesado; `share/` se copia como el resto de componentes.

## Test end-to-end local (`share/test/e2e.js`) — criterio de aceptación

Sin depender de pares de internet: arranca un **tracker local** (`bittorrent-tracker`) y dos
instancias de Share (A y B) con data dirs y puertos distintos, cada una con un `library.json`
de prueba que apunta a `sample-media/`:

1. A comparte un ítem (`POST /api/shares`) → obtiene magnet + catálogo firmado + code.
2. B añade a A por su código (`POST /api/peers {code}`) → resuelve y **verifica la firma** del
   catálogo → aparece el ítem en `GET /api/mesh/catalog` de B.
3. B hace `GET /api/mesh/stream/<node8>/<shareId>` con `Range: bytes=0-N` → recibe **bytes reales**
   del vídeo (status 206/200, cuerpo no vacío, primeros bytes coherentes con el contenedor).
4. Limpieza: parar engines, trackers e instancias sin procesos colgados.

El builder ejecuta este test hasta verlo en verde. Documentar en `share/README.md` cómo correrlo
(`node test/e2e.js`) y cómo probar contra RomeFlix real en dev
(`ROMEFLIX_MESH_LIBRARY=./.data/library.json node src/index.js`).

## Estructura de archivos (componente mesh)

```
share/
├── package.json          # deps propias: peerflix (+ create-torrent, torrent-stream|webtorrent, bittorrent-dht, bittorrent-tracker[dev])
├── README.md
├── src/
│   ├── index.js          # arranque: config, identidad, HTTP API, ciclo de vida
│   ├── config.js         # lectura de env con defaults
│   ├── identity.js       # claves ed25519, nodeId, node.json
│   ├── invite.js         # codificar/decodificar código de invitación
│   ├── catalog.js        # construir/firmar/verificar/canonicalizar catálogo
│   ├── seeder.js         # create-torrent + siembra (motor elegido) + siembra del catálogo
│   ├── dht.js            # BEP44 put/get firmado (con degradación)
│   ├── peers.js          # nodos suscritos: resolver catálogo, persistencia
│   ├── consumer.js       # peerflix bajo demanda, streams, caché LRU, límites
│   ├── library.js        # lectura de library.json de RomeFlix
│   └── api.js            # rutas /api/* de Share
└── test/e2e.js           # test de aceptación con tracker local
```

Propiedad de archivos: el componente **mesh** escribe en `share/`. La integración toca
`server/` (componente server-int), `web/` (web-int) y `system/`+`install.sh`+`image/` (sys-int).
