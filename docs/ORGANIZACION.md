# Organización de la biblioteca — Convención de carpetas

Guía práctica para nombrar carpetas y archivos de modo que RomeFlix los clasifique
y enriquezca correctamente. Todo es **tolerante**: si algo no encaja, el elemento
sigue apareciendo como vídeo suelto; estas reglas solo mejoran la detección y el
emparejamiento de metadatos.

## Idea general

RomeFlix decide la categoría por la carpeta de nivel superior y **también por el
contenido**. Gracias a la autodetección de series, un archivo con pinta de episodio
dentro de cualquier carpeta-colección se reconoce como episodio aunque la carpeta no
se llame `Series` o `Películas`. Aun así, usar nombres claros ayuda al emparejamiento.

## Series y anime

- Pon cada serie en su propia carpeta; el nombre de la carpeta es el **nombre de la serie**.
- En anime, cada temporada/etapa (stage) es una serie aparte: **nómbrala como su propia serie**.
- Archivos de episodio, dos formatos admitidos:
  - `Serie - NN - Título.ext` — por ejemplo `Initial D - 1st Stage - 01 - The Ultimate Tofu Store Drift.mp4`
  - `Serie SxxExx.ext` — por ejemplo `Breaking Bad S02E05.mkv` (o `Serie 1x05.ext`)

Estructura recomendada:

```
Initial D/
  Initial D - 1st Stage/
    Initial D - 1st Stage - 01 - The Ultimate Tofu Store Drift.mp4
    Initial D - 1st Stage - 02 - ...
  Initial D - 2nd Stage/
    Initial D - 2nd Stage - 01 - ...
```

Con la autodetección, la carpeta `Initial D - 1st Stage/` se reconoce como serie
(con sus números de episodio) sin necesitar una carpeta `Series` por encima.

## Películas

- Colócalas bajo una carpeta `Películas` o `Movies`.
- Nombra cada archivo como `Título (Año).ext` — por ejemplo `Blade Runner (1982).mkv`.
- Una película = un archivo. Las películas **nunca** se convierten en serie automáticamente.

```
Películas/
  Blade Runner (1982).mkv
  El Padrino (1972).mp4
```

## Vídeos familiares / caseros

- Colócalos bajo una carpeta `Videos` o `Home`.
- Estos vídeos **no se envían** a proveedores de metadatos externos (privacidad) y
  nunca se serializan automáticamente como episodios.

```
Videos/
  Cumpleaños 2023.mp4
  Vacaciones playa.mov
```

## Notas

- Con la nueva autodetección **ya no necesitas** carpetas de nivel superior `Series`
  o `Películas`; una colección genérica (p. ej. `RomeFlix/`) basta. Aun así, mantener
  esas carpetas sigue ayudando a clasificar con precisión.
- Números de 4 dígitos se tratan como **año**, no como número de episodio.
- El proveedor de metadatos se elige en la configuración (`metadata.provider`):
  `tmdb` (por defecto) o `jikan` (MyAnimeList, sin API key, ideal para anime). La
  valoración se muestra etiquetada por su fuente: **TMDB** o **MAL**.
