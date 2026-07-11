# HomeFlix Mesh (`share/`)

Aplicación **independiente** que convierte cada instalación de HomeFlix en un **nodo** de una red
P2P (BitTorrent). Permite compartir tu **propia** biblioteca (vídeos caseros/familiares, material del
que tienes derechos) con otros nodos de confianza y reproducir la de ellos, **sin servidor central**.

> **Comparte solo contenido tuyo.** No hay búsqueda pública ni índice de terceros: solo ves el
> catálogo de los nodos cuyo código de invitación añadiste explícitamente. Los catálogos van
> firmados (ed25519) y se verifican con la clave pública del **código**, nunca con lo que devuelva
> la red.

Corre como su propio proceso/servicio, en su propio puerto (por defecto **8100**) y con sus propias
dependencias. El servidor HomeFlix se integra con la malla solo por HTTP; si la malla no responde,
simplemente no aparece (degradación elegante). Este componente implementa el contrato
[`docs/MESH.md`](../docs/MESH.md), que extiende [`docs/CONTRACT.md`](../docs/CONTRACT.md).

## Motor P2P

- **Consumo/streaming:** **peerflix** (motor primario, como pide el contrato). Abre el magnet del
  ítem remoto y sirve el fichero con soporte Range mientras descarga; HomeFlix Mesh lee de él por
  streams y añade la gestión de Range, la caché LRU, el límite de streams simultáneos y el
  apagado por inactividad.
- **Siembra (seed):** `create-torrent` origina el `.torrent`/magnet del fichero local y
  **`torrent-stream`** (mismo ecosistema que peerflix) verifica por hash el fichero ya presente y lo
  siembra sin copiarlo. El propio `catalog.json` firmado también se siembra como torrent, y su
  `infoHash` (`catalogInfoHash`) es lo que se publica/entrega para descubrir el "último catálogo".
- **Descubrimiento del "último catálogo":** BEP44 (ítems mutables del DHT, `bittorrent-dht`
  `put`/`get`) firmado con la clave del nodo. Con **degradación**: si el DHT está desactivado, sin
  pares o agota el tiempo, se usa el `catalogInfoHash` incrustado en el código de invitación
  (instantánea de arranque).

### ¿Se sustituyó peerflix por webtorrent?

**No.** peerflix + `torrent-stream` + `create-torrent` + `bittorrent-dht` **instalan y funcionan en
Node 24** (CommonJS); el motor se mantiene tal cual pide el contrato. No fue necesario el fallback a
webtorrent. Las únicas dependencias nativas presentes son `bufferutil`/`utf-8-validate` (opcionales,
con *prebuilds*); no se usa `utp-native`.

**Nota de interoperabilidad del tracker (solo afecta al test).** El stack cliente de tracker que
empaquetan `torrent-stream`/`peerflix` (a través de `torrent-discovery` → `bittorrent-tracker@7`)
habla el protocolo BEP3 clásico y funciona con cualquier tracker HTTP/UDP estándar (incluidos los
públicos por defecto: `opentrackr`, etc.). El servidor de tracker `bittorrent-tracker@9` **no** es
compatible con ese cliente clásico en Node 24 (el anuncio no obtiene respuesta), así que el
tracker **local** del test e2e usa `bittorrent-tracker@7.7.0` — la versión que casa con el cliente
del motor. Es una dependencia **solo de desarrollo**; no cambia el comportamiento en producción,
donde los nodos anuncian a trackers estándar y/o al DHT.

## Configuración (variables de entorno)

Share no necesita fichero de configuración propio; todo se lee del entorno con valores por defecto
pensados para la Raspberry Pi:

| Variable | Por defecto | Descripción |
|---|---|---|
| `HOMEFLIX_MESH_PORT` | `8100` | Puerto de la API HTTP de Share |
| `HOMEFLIX_MESH_HOST` | `127.0.0.1` | Interfaz de escucha de la API |
| `HOMEFLIX_MESH_DATA` | `/var/lib/homeflix/mesh` | Datos: `node.key`, `node.json`, `catalog.json`, `peers.json`, `shares.json` |
| `HOMEFLIX_MESH_LIBRARY` | `/var/lib/homeflix/library.json` | `library.json` de HomeFlix (rutas absolutas para sembrar) |
| `HOMEFLIX_MESH_CACHE` | `<DATA>/cache` | Caché de streams y catálogos remotos |
| `HOMEFLIX_MESH_CACHE_LIMIT` | `8 GiB` | Límite de caché en bytes (expulsión LRU) |
| `HOMEFLIX_MESH_MAX_STREAMS` | `3` | Máximo de streams peerflix simultáneos (503 si se supera) |
| `HOMEFLIX_MESH_IDLE_TIMEOUT` | `300000` | ms sin lectores antes de apagar un engine |
| `HOMEFLIX_MESH_BOOTSTRAP` | `0.0.0.0` | Interfaz de enlace del nodo/DHT |
| `HOMEFLIX_MESH_TRACKERS` | trackers públicos | Lista (separada por espacios/comas) de trackers embebidos |
| `HOMEFLIX_MESH_TORRENT_DHT` | `true` | DHT de `torrent-stream`/`peerflix` para descubrir pares |
| `HOMEFLIX_MESH_DHT_ENABLED` | `true` | DHT BEP44 para el puntero de "último catálogo" |
| `HOMEFLIX_MESH_DHT_BOOTSTRAP` | bootstrap público | `false`/`none`/`off` = DHT aislado; o lista de routers |

El servidor HomeFlix apunta a Share con el bloque `"mesh": { "enabled": true, "url": "http://127.0.0.1:8100" }`
en `/etc/homeflix/config.json`.

## API (puerto 8100)

Errores como `{ "error": "…" }` con el status apropiado; todo el texto de usuario en español.

| Endpoint | Descripción |
|---|---|
| `GET /api/status` | `{ nodeId, node8, name, sharingCount, peerCount, activeStreams, engine }` |
| `GET /api/identity` | `{ id, node8, name, inviteCode, link }` |
| `POST /api/identity {name}` | renombra el nodo, re-firma y re-siembra el catálogo |
| `GET /api/shares` | ítems locales compartidos |
| `POST /api/shares {itemId}` | comparte un ítem de la biblioteca (crea torrent, siembra, actualiza catálogo) → `202` |
| `POST /api/shares/bulk {category}` | comparte toda una categoría (o `"all"`) |
| `DELETE /api/shares/:shareId` | deja de compartir |
| `GET /api/peers` | nodos suscritos |
| `POST /api/peers {code}` | añade un nodo por código; resuelve y **verifica la firma** de su catálogo → `201` |
| `DELETE /api/peers/:node8` | elimina el nodo |
| `POST /api/peers/:node8/refresh` | re-resuelve el catálogo (BEP44 → fallback) |
| `GET /api/mesh/catalog` | agregado de ítems remotos, listo para HomeFlix |
| `GET /api/mesh/item/:node8/:shareId` | metadata completa de un ítem remoto |
| `GET /api/mesh/stream/:node8/:shareId` | stream con Range del ítem (`X-HomeFlix-Mode: mesh`) |
| `GET /api/mesh/thumb/:node8/:shareId.jpg` | miniatura del catálogo o 302 a placeholder |

## Estructura

```
share/
├── package.json          # peerflix, create-torrent, torrent-stream, parse-torrent, bittorrent-dht; bittorrent-tracker[dev]
├── README.md
├── src/
│   ├── index.js          # arranque: config, identidad, siembra inicial, ciclo de vida, API
│   ├── config.js         # env con valores por defecto
│   ├── identity.js       # claves ed25519 (crypto nativo), nodeId, node.json
│   ├── invite.js         # código de invitación HFX1- (codificar/decodificar defensivo)
│   ├── catalog.js        # construir/canonicalizar/firmar/verificar catálogo
│   ├── seeder.js         # create-torrent + siembra (torrent-stream) del fichero y del catálogo
│   ├── dht.js            # BEP44 put/get firmado con degradación
│   ├── peers.js          # nodos suscritos: resolver catálogo (BEP44→fallback), verificar, persistir
│   ├── consumer.js       # peerflix bajo demanda, streams Range, caché LRU, límites, idle timeout
│   ├── library.js        # lectura de library.json de HomeFlix
│   └── api.js            # rutas /api/*
└── test/e2e.js           # test de aceptación con tracker local
```

## Ejecutar el test de aceptación (e2e)

```bash
cd share
npm install      # o: npm ci
node test/e2e.js # imprime "VERDE" y sale con código 0 si pasa
```

El test es **offline y autónomo**: levanta un tracker local, arranca dos nodos (A y B) con data dirs
y puertos distintos y un `library.json` de prueba que apunta a `../sample-media`, comparte un ítem
desde A, lo añade en B por su código (verificando la firma del catálogo) y hace un `stream` con
`Range` que recibe **bytes reales** del vídeo (206, cuerpo no vacío, magic bytes del contenedor
intactos). Al terminar apaga engines, tracker e instancias sin dejar procesos colgados. Desactiva
ambos DHT y usa el tracker local para que el resultado sea determinista.

## Desarrollo contra HomeFlix real

Arranca Share apuntando al `library.json` que genera el servidor HomeFlix en desarrollo:

```bash
cd share
HOMEFLIX_MESH_LIBRARY=../.data/library.json \
HOMEFLIX_MESH_DATA=./.data-mesh \
HOMEFLIX_MESH_PORT=8100 \
node src/index.js
```

(El servidor de HomeFlix en dev se levanta, por ejemplo, con
`HOMEFLIX_PORT=8080 HOMEFLIX_MEDIA=./sample-media HOMEFLIX_DATA=./.data node server/src/index.js`,
lo que escribe `./.data/library.json`.) Después:

```bash
curl http://127.0.0.1:8100/api/status
curl http://127.0.0.1:8100/api/identity      # copia el inviteCode para otro nodo
curl -X POST http://127.0.0.1:8100/api/shares -H 'Content-Type: application/json' -d '{"itemId":"<id>"}'
```

## Seguridad

- Escrituras confinadas a `cache/` (se rechazan rutas con `..`, absolutas o traversal).
- `node8` validado con `^[a-f0-9]{8}$` y `shareId`/`infoHash` con `^[a-f0-9]{40}$`.
- El código de invitación se parsea de forma defensiva: prefijo, base64url, JSON, `pk` de 32 bytes,
  `cat` de 40 hex y consistencia clave↔nodo; una entrada inválida devuelve un error claro, nunca una
  excepción sin capturar.
- Las firmas de catálogo se verifican con la clave del **código**, no con la de la red.
- La clave privada se guarda en `node.key` (PEM) con permisos `600`.
- Solo se siembran ficheros presentes en `library.json` de HomeFlix; nunca rutas arbitrarias del
  cliente. Los magnets se validan antes de pasarlos a peerflix y jamás se invoca un shell con
  interpolación.
