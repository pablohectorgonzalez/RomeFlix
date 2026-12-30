# RomeFlix para Android (TV + móvil)

Cliente **nativo** de RomeFlix en Kotlin + Jetpack Compose + Media3/ExoPlayer.
Un solo APK que se adapta a **Android TV** (navegación por control remoto) y a
**celular/tablet** (táctil). Consume la biblioteca de dos formas (híbrido):

1. **Cliente del servidor RomeFlix** — descubre el Pi por mDNS, navega la API REST
   y reproduce por `/stream/:id` (direct/remux/transcode y el mesh con peerflix).
2. **Nodo P2P directo** — motor de torrent nativo (**jlibtorrent**) que se une al
   enjambre BitTorrent y reproduce sin depender de que el Pi esté encendido. El
   código de invitación `RFX1-…` y el catálogo firmado son **byte-compatibles**
   con la malla Node (`share/`).

**¿Solo quieres usarla?** Descarga el APK y sigue los pasos del
[README principal](../README.md#en-android-tv). Este documento es para compilarla.

`applicationId = com.romeflix.tv`. Todo el texto visible está en español; el
código y los comentarios, en inglés.

## Requisitos

- **JDK 17** y el **SDK de Android** (Platform 34), o **Android Studio** (Koala o
  superior), que trae ambos.
- Un dispositivo o emulador con **Android 6 (API 23)** o superior, con procesador
  **arm64-v8a** o **armeabi-v7a** (TV y celulares) o **x86_64** (emulador).

## Abrir y compilar

1. En Android Studio: **File ▸ Open…** y selecciona la carpeta `android/`.
2. La primera sincronización de Gradle descargará las dependencias del catálogo
   (`gradle/libs.versions.toml`).
3. Compilar el APK de depuración:

   ```bash
   ./gradlew :app:assembleDebug
   ```

   El APK queda en `app/build/outputs/apk/debug/app-debug.apk`.

   Fuera de Android Studio, indica dónde está el SDK con `ANDROID_HOME` o con
   `sdk.dir=...` en `android/local.properties`.

## Instalar y ejecutar

```bash
# Con el dispositivo/emulador conectado por adb:
./gradlew :app:installDebug
# o instala el APK directamente:
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

En Android TV el icono aparece en la fila de apps (banner Leanback). En teléfono,
en el cajón de aplicaciones.

### Primer uso

1. **Servidor**: en la pantalla de onboarding elige un RomeFlix descubierto por
   la red, o **añádelo manualmente** por host/IP (p. ej. `romeflix.local`,
   puerto 80 por defecto). Un servidor lanzado con `run-native.sh` usa el puerto
   **8080** y no se anuncia por mDNS: hay que añadirlo a mano (`IP:8080`).
2. **Perfil**: elige o crea un perfil ("¿Quién está viendo?").
3. **Modo P2P** (opcional): pega un código `RFX1-…` (o abre un enlace
   `romeflix-mesh://RFX1-…`) para suscribirte a un nodo y ver su contenido
   directamente del enjambre.

## Probar el P2P (la parte que requiere dispositivo real)

El motor jlibtorrent usa librerías nativas (`.so`), incluidas para arm64-v8a,
armeabi-v7a y x86_64 (ver `abiFilters`). Por eso:

- **Emulador**: usa una imagen **x86_64**. Un emulador ARM traducido puede no
  cargar el `.so`.
- **TV / teléfono real**: arm64-v8a o armeabi-v7a.

Flujo de prueba de interoperabilidad con la malla Node:

1. En un Pi con la malla (`share/`) activa, obtén el código de invitación
   (`RFX1-…`) desde la pantalla de red.
2. En Android, pantalla **Ajustes ▸ Nodos P2P ▸ Añadir nodo**, pega el código.
3. El cliente descarga el **catálogo firmado** por su infoHash y **verifica la
   firma ed25519** con la clave pública del propio código (BouncyCastle). Si no
   verifica, el nodo se rechaza.
4. Al reproducir un ítem de la red, jlibtorrent arranca con **descarga secuencial**
   y lo expone por un **servidor HTTP local** (NanoHTTPD, `127.0.0.1`) con soporte
   Range para que ExoPlayer reproduzca mientras descarga (equivalente a peerflix).

## Estructura del módulo

```
app/src/main/java/com/romeflix/tv/
├── RomeFlixApp.kt · MainActivity.kt · di/AppContainer.kt   (scaffold)
├── core/          modelos @Serializable, Result, form-factor, constantes  (scaffold)
├── data/api/      Retrofit service + DTOs (mapeo exacto de la API)
├── data/discovery NSD mDNS _http._tcp + entrada manual
├── data/prefs/    DataStore: servidores, perfil activo, nodos P2P
├── data/repo/     ServerRepository + MeshRepository + unificación híbrida
├── p2p/           jlibtorrent, invite RFX1-, catálogo firmado, ed25519
├── player/        wrapper Media3, timeline virtual, selección de pistas
├── ui/theme · ui/common                                    (compartido)
├── ui/phone/      pantallas táctiles
└── ui/tv/         pantallas TV (androidx.tv)
```

`core/` es el contrato de tipos que el resto de módulos consume. `AppContainer`
es la raíz de inyección de dependencias manual (sin Hilt/kapt) y cablea los
repositorios y servicios.

## Limitaciones conocidas

- El P2P directo es experimental: fuera de la red local puede no conectar si el
  proveedor de internet usa CGNAT.
- En modos `remux`/`transcode`/`mesh` la barra de progreso es **virtual**: el
  seek recarga la URL con `?start=N` (no hay seek nativo por Range).
- El descubrimiento mDNS requiere que la app tenga acceso multicast en la red
  (permiso `CHANGE_WIFI_MULTICAST_STATE`); algunas redes corporativas lo bloquean:
  usa "añadir manualmente".
