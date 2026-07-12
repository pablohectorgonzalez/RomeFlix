# RomeFlix para Android (TV + móvil) — Contrato del cliente (v1)

Cliente **nativo Android** (Kotlin + Jetpack Compose + Media3/ExoPlayer) para **Android TV**
(navegación por control remoto) y **celular/tablet** (táctil). Accede a la biblioteca personal
de dos formas (**híbrido**):

1. **Cliente del servidor RomeFlix** (camino principal): descubre el Pi en la red, navega la API
   REST y reproduce por los endpoints del servidor (direct/remux/transcode y el mesh con peerflix).
2. **Nodo P2P directo** (opcional): motor de torrent nativo (**jlibtorrent**, el equivalente de
   peerflix en Android) que se une al enjambre BitTorrent y reproduce directamente desde los nodos
   que siembran, **sin depender de que el Pi esté encendido**. El formato del código de invitación
   y del catálogo firmado es **byte-compatible** con la malla Node (`share/`), así que un Android
   puede consumir lo que comparte un Pi y viceversa.

Este documento es **vinculante**. Todo texto visible en español; identificadores y comentarios en
inglés. **Nota de verificación:** el equipo de desarrollo no tiene el SDK de Android; el APK se
compila en Android Studio. El código debe ser idiomático y compilable; versiones fijadas abajo.

## Módulo objetivo y versiones (fijar exactamente)

- Un solo módulo de app `:app`, `applicationId = "com.romeflix.tv"` (phone + TV en un APK).
- `minSdk = 23` (Android 6; cubre Android TV antiguos), `targetSdk = 34`, `compileSdk = 34`.
- Gradle Kotlin DSL + **version catalog** (`gradle/libs.versions.toml`). Versiones:
  - Android Gradle Plugin `8.5.2`, Kotlin `1.9.24`, KSP no requerido.
  - Compose BOM `2024.06.00`, Compose compiler acorde a Kotlin 1.9.24.
  - `androidx.tv:tv-material:1.0.0-rc01` (Compose para TV), `androidx.tv:tv-foundation:1.0.0-alpha11`.
  - Media3 (ExoPlayer) `1.3.1` (`media3-exoplayer`, `media3-ui`, `media3-datasource`, `media3-exoplayer-hls` no necesario).
  - Retrofit `2.11.0` + `kotlinx-serialization-json:1.6.3` + converter `retrofit2-kotlinx-serialization-converter:1.0.0`; OkHttp `4.12.0`.
  - Coil Compose `2.6.0` (carga de imágenes).
  - Navigation Compose `2.7.7`; Lifecycle/ViewModel Compose `2.8.2`; DataStore Preferences `1.1.1`.
  - **jlibtorrent** `com.frostwire:jlibtorrent:1.2.19.0` + ABIs `jlibtorrent-android-arm64:1.2.19.0`,
    `jlibtorrent-android-x86_64:1.2.19.0` (arm64 = Android TV/box reales; x86_64 = emulador).
  - **NanoHTTPD** `org.nanohttpd:nanohttpd:2.3.1` (puente jlibtorrent → ExoPlayer sobre HTTP local).
  - Ed25519: usar **BouncyCastle** `org.bouncycastle:bcprov-jdk18on:1.78.1` (verificación de firma
    compatible con `crypto.verify(null, msg, spkiKey)` de Node en todos los minSdk).
- **DI ligera manual** (`AppContainer`, sin Hilt/kapt) para minimizar riesgo de build sin compilador.
- Sin recursos remotos embebidos; todo offline salvo el arte de TMDB que ya sirve el servidor.

## Estructura de archivos (propiedad por módulo del workflow)

```
android/
├── settings.gradle.kts · build.gradle.kts · gradle.properties · .gitignore
├── gradle/libs.versions.toml
├── gradle/wrapper/gradle-wrapper.properties         (el JAR lo genera Android Studio)
├── README.md                                        (cómo abrir/compilar, y probar el P2P)
└── app/
    ├── build.gradle.kts · proguard-rules.pro
    └── src/main/
        ├── AndroidManifest.xml                      (LEANBACK_LAUNCHER + MAIN/LAUNCHER, banner TV)
        ├── res/                                     (themes, strings-es, mipmap, tv banner, colores)
        └── java/com/romeflix/tv/
            ├── RomeFlixApp.kt · MainActivity.kt · di/AppContainer.kt
            ├── core/            (modelos comunes, Result, form-factor, constantes)  ← contrato
            ├── data/api/        (Retrofit service + DTOs, mapeo EXACTO de la API)
            ├── data/discovery/  (NSD mDNS _http._tcp + entrada manual de servidor)
            ├── data/prefs/      (DataStore: servidores, perfil activo, nodos P2P, ajustes)
            ├── data/repo/       (ServerRepository + MeshRepository + unificación híbrida)
            ├── p2p/             (jlibtorrent engine, invite RFX1-, catálogo firmado, ed25519)
            ├── player/          (Media3 wrapper, timeline virtual, selección de pistas)
            ├── ui/theme/        (Compose theme dark #0b0b0f / acento #e50914)
            ├── ui/common/       (componentes compartidos: fila, tarjeta, foco)
            ├── ui/phone/        (pantallas táctiles con Compose)
            └── ui/tv/           (pantallas TV con androidx.tv Compose)
```

Propiedad: cada agente escribe SOLO en su subárbol. `core/` define los modelos e interfaces
compartidas y lo escribe el agente de scaffolding PRIMERO en el contrato (abajo) para que el resto
compile contra ellos.

## Modelos compartidos (`core/`) — contrato de tipos

Kotlin `@Serializable`, calcados a la API del servidor (ver `server/src/api.js`). Campos que el
servidor no manda son nullable.

```kotlin
@Serializable data class LibraryResponse(val rows: List<Row>)
@Serializable data class Row(val key: String, val title: String, val items: List<Card>)

// Card cubre ItemSummary, showCard (type="show") y mesh. Nullable lo específico.
@Serializable data class Card(
  val id: String, val type: String, val title: String,
  val year: Int? = null, val duration: Double? = null, val category: String? = null,
  val show: String? = null, val season: Int? = null, val episode: Int? = null,
  val progress: Progress? = null,
  // showCard:
  val itemCount: Int? = null, val meta: SeriesMeta? = null,
  // enriquecido (de88566):
  val tmdbRating: Double? = null, val metaSource: String? = null,
  val genres: List<String> = emptyList(), val hasArt: Boolean = false,
  // mesh:
  val nodeName: String? = null, val node8: String? = null, val hasThumb: Boolean = false
)
@Serializable data class Progress(val position: Double, val duration: Double? = null)
@Serializable data class SeriesMeta(
  val title: String? = null, val overview: String = "", val genres: List<String> = emptyList(),
  val tmdbRating: Double? = null, val source: String? = null, val poster: Boolean = false,
  val backdrop: Boolean = false, val posterItemId: String? = null, val backdropItemId: String? = null
)
@Serializable data class Status(
  val name: String, val version: String, val mode: String, val scanning: Boolean,
  val drives: List<Drive>, val itemCount: Int,
  val metadata: MetaStatus? = null, val mesh: MeshStatus? = null
)
@Serializable data class ShowDetail(val title: String, val seasons: List<Season>, val meta: SeriesMeta? = null)
@Serializable data class Season(val season: Int, val seasonName: String? = null, val episodes: List<Card>)
// Perfiles, progreso, mesh identity/peers según los endpoints de abajo.
```

`MediaSource` unificado del cliente (fuente híbrida):
```kotlin
sealed interface PlaybackSource {
  data class Server(val baseUrl: String, val itemId: String, val startSeconds: Double): PlaybackSource
  data class MeshDirect(val infoHash: String, val magnet: String, val startSeconds: Double): PlaybackSource
}
```

## API del servidor consumida (base `http://<host>[:80]/api`)

Mapear con Retrofit, EXACTO (ver rutas reales en `server/src/api.js`):

| Método | Ruta | Uso en el cliente |
|---|---|---|
| GET | `/status` | nombre, versión, discos, escaneo, metadata/mesh flags |
| GET | `/library?profile=<id>` | filas de Home (continue/recent/movies/shows/home/col-*/mesh) |
| GET | `/items/:id?profile=<id>` | detalle (incluye `resumePosition`); acepta ids `mesh:<node8>:<shareId>` |
| GET | `/shows/:slug` | temporadas (con `seasonName`) y episodios |
| GET | `/search?q=` | resultados |
| GET | `/stream/:id?start=<seg>&quality=<1080\|720\|480\|max>` | **reproducción**; header `X-RomeFlix-Mode: direct\|remux\|transcode\|mesh` |
| GET | `/thumb/:id.jpg` · `/poster/:id.jpg` · `/backdrop/:id.jpg` | imágenes (Coil) |
| GET | `/profiles` · POST `/profiles` · DELETE `/profiles/:id` | perfiles (avatar emoji, máx 8) |
| GET | `/progress?profile=` · POST `/progress {profile,item,position,duration}` | progreso (guardar cada ~10 s) |
| POST | `/scan` · POST `/metadata/refresh` · POST `/metadata/enabled` | ajustes |
| GET | `/items/:id/matches` · POST `/items/:id/metadata` | corrección manual de metadatos (opcional en UI) |
| GET/POST/DELETE | `/mesh/*` | identidad del nodo del Pi, peers, shares (pantalla de malla) |

Reproducción: construir `MediaItem` con la URL `/stream/:id`. Como el servidor decide el modo,
el cliente detecta con una **petición HEAD/parcial** el header `X-RomeFlix-Mode`; en `remux`,
`transcode` y `mesh` usa **timeline virtual** (barra basada en `duration` del item; el seek
recarga la URL con `?start=N` y suma el offset al reloj), idéntico al reproductor web. En `direct`
usa el seek nativo de ExoPlayer (Range). Reportar progreso cada 10 s, en pausa y al salir.

## Nodo P2P directo (`p2p/`) — compatible con la malla Node

Reimplementa en Kotlin la lógica de `share/src/` con **el mismo formato de bytes** para interop:

- **invite**: parseo defensivo de `"RFX1-" + base64url(JSON{v,id,pk,name,cat,tr})`; validar `pk`
  32 bytes, `id == hex(pk)`, `cat` 40-hex. Enlace `romeflix-mesh://<code>`.
- **catálogo firmado**: descargar el torrent del catálogo (por su infoHash `cat`) con jlibtorrent,
  parsear `{catalog, sig}`, **verificar ed25519** de `sig` sobre el **JSON canónico** (claves
  ordenadas, mismo algoritmo que `catalog.js` `canonicalJSON`) con la clave pública del código
  (NO la de la red). Rechazar si no verifica.
- **consumo**: por cada ítem del catálogo (magnet), arrancar jlibtorrent con **descarga secuencial**
  (prioridad de piezas de adelante hacia atrás; priorizar la ventana alrededor del punto de
  reproducción), y exponer el fichero por un **servidor HTTP local** (NanoHTTPD, `127.0.0.1:puerto`)
  con soporte Range para que ExoPlayer reproduzca mientras descarga (equivalente a peerflix).
  Límite de descargas activas y caché con expulsión (como el `consumer.js`). Confinar escritura a
  la caché de la app.
- Los nodos añadidos se guardan en DataStore; su catálogo se cachea. La UI mezcla estos ítems con
  los del servidor (fuente `MeshDirect`). El identity del propio dispositivo es **opcional** (por
  defecto el móvil solo consume; no siembra salvo activarlo).

## Interfaz (Compose, dark #0b0b0f / acento #e50914)

Detección de form-factor: `uiMode` LEANBACK o `FEATURE_LEANBACK`/pantalla → `ui/tv/`, si no `ui/phone/`.
Comparten `core/`, `data/`, `player/`, `ui/theme`, `ui/common`. Rutas de navegación equivalentes.

Pantallas (ambas plataformas):
1. **Servidores/onboarding**: lista de servidores descubiertos por mDNS + "añadir manualmente"
   (host/IP) + "modo P2P" (pegar código RFX1-). Recordar en DataStore.
2. **Perfiles**: "¿Quién está viendo?", avatares emoji, crear/borrar (API `/profiles`).
3. **Home**: hero con backdrop del ítem destacado + filas horizontales; tarjetas con **póster real**
   (`/poster`, Coil) o thumb, barra de progreso roja, rating con etiqueta de fuente (TMDB/MAL),
   insignia de nodo en ítems mesh. TV: foco con control remoto (D-pad), escalado al enfocar.
4. **Detalle**: backdrop, sinopsis, géneros, rating, año/duración; botón Reproducir/Reanudar; series
   → temporadas (con `seasonName`) y episodios con progreso.
5. **Reproductor**: Media3 `PlayerView`/Compose, controles propios (play/pausa, ±10 s, barra con
   seek —virtual o nativo según modo—, volumen, calidad para transcode, siguiente episodio, pistas
   de audio/subtítulos que exponga ExoPlayer). Guardar progreso. TV: mando (OK, ←/→, atrás).
6. **Búsqueda** (con debounce), **Ajustes** (servidores, re-escanear, metadatos, nodos P2P, versión).

Estados vacíos amables. Accesible por D-pad en TV y táctil en móvil.

## Criterios de calidad

- Compilable e idiomático; versiones fijadas; sin dependencias fuera de las listadas.
- El P2P (`p2p/`) es la parte que más requiere prueba en dispositivo real; documentarlo en el README.
- `android/README.md`: abrir en Android Studio, `./gradlew :app:assembleDebug`, instalar en TV/móvil,
  configurar servidor o pegar un código RFX1-, y limitaciones conocidas.
- `android/.gitignore`: `build/`, `.gradle/`, `local.properties`, `*.apk`, `.idea/`, `.cxx/`.
```
