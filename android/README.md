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

`applicationId = com.romeflix.tv`. Todo el texto visible está en español; el
código y los comentarios, en inglés.

## Requisitos

- **Android Studio** (Koala/Ladybug o superior) con el Android SDK (Platform 34).
- **JDK 17** (lo trae Android Studio).
- Un dispositivo o emulador con **Android 6 (API 23)** o superior.
  - Android TV real / TV-box: ABI **arm64-v8a**.
  - Emulador: imagen de sistema **x86_64** (Android TV o teléfono).

> El equipo de desarrollo del servidor **no tiene el SDK de Android**: este módulo
> se compila en Android Studio, no en el CI del Pi. El código está fijado a las
> versiones exactas del contrato (`docs/ANDROID.md`) y revisado por lectura.

## Abrir y compilar

1. En Android Studio: **File ▸ Open…** y selecciona la carpeta `android/`.
2. La primera sincronización de Gradle descargará las dependencias del catálogo
   (`gradle/libs.versions.toml`).
3. Compilar el APK de depuración:

   ```bash
   ./gradlew :app:assembleDebug
   ```

   El APK queda en `app/build/outputs/apk/debug/app-debug.apk`.

### Nota sobre el Gradle Wrapper JAR

Este repo incluye los scripts `gradlew`/`gradlew.bat` y
`gradle/wrapper/gradle-wrapper.properties` (Gradle **8.7**, el mínimo para AGP
8.5.2), pero **no** el binario `gradle/wrapper/gradle-wrapper.jar` (no se versiona
binario). Android Studio lo genera al abrir el proyecto. Si compilas por línea de
comandos sin Studio, genera el wrapper una vez con un Gradle del sistema:

```bash
gradle wrapper --gradle-version 8.7
```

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
   puerto 80 por defecto).
2. **Perfil**: elige o crea un perfil ("¿Quién está viendo?").
3. **Modo P2P** (opcional): pega un código `RFX1-…` (o abre un enlace
   `romeflix-mesh://RFX1-…`) para suscribirte a un nodo y ver su contenido
   directamente del enjambre.

## Probar el P2P (la parte que requiere dispositivo real)

El motor jlibtorrent usa librerías nativas (`.so`) que **solo existen para las
ABIs arm64-v8a y x86_64** (ver `abiFilters`). Por eso:

- **Emulador**: usa una imagen **x86_64**. Un emulador ARM traducido puede no
  cargar el `.so`.
- **TV-box / teléfono real**: arm64-v8a.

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

- El `gradle-wrapper.jar` no se versiona (lo genera Studio) — ver arriba.
- jlibtorrent solo trae `.so` para arm64-v8a y x86_64; otras ABIs no reproducen
  por P2P (sí por servidor).
- En modos `remux`/`transcode`/`mesh` la barra de progreso es **virtual**: el
  seek recarga la URL con `?start=N` (no hay seek nativo por Range).
- El descubrimiento mDNS requiere que la app tenga acceso multicast en la red
  (permiso `CHANGE_WIFI_MULTICAST_STATE`); algunas redes corporativas lo bloquean:
  usa "añadir manualmente".
- Sin SDK en el equipo del servidor, la compilación se valida en Android Studio.
