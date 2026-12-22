<div align="center">

<img src="docs/icono.png" alt="Icono de MidiMagic" width="128" height="128">

# MidiMagic

### De audio a MIDI, directamente en tu navegador

Sube una canción, un video o una grabación y conviértela en notas que puedes escuchar, corregir y descargar.<br>
**Gratis, sin registro, sin anuncios y sin subir tu audio a ningún servidor.**

[![Abrir la app](https://img.shields.io/badge/▶_Abrir_la_app-kadmiel.cl%2FMidiMagic-a78bfa?style=for-the-badge)](https://kadmiel.cl/MidiMagic/)

[![Pruebas](https://github.com/gbrss/MidiMagic/actions/workflows/test.yml/badge.svg)](https://github.com/gbrss/MidiMagic/actions/workflows/test.yml)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-2dd4bf)](LICENSE)
![PWA](https://img.shields.io/badge/PWA-instalable-6366f1)
![Idiomas](https://img.shields.io/badge/idiomas-ES_%7C_EN-8b5cf6)
![Node](https://img.shields.io/badge/Node-%E2%89%A5_22.12-339933?logo=node.js&logoColor=white)

**[English version of the app](https://kadmiel.cl/MidiMagic/en/)**

</div>

---

## Así se ve

<table>
  <tr>
    <th width="50%">1. Carga tu audio</th>
    <th width="50%">2. Revisa y ajusta</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/inicio.png" alt="Pantalla de inicio con las opciones para cargar, grabar o buscar música"></td>
    <td valign="top"><img src="docs/resultado.png" alt="Piano roll con las notas detectadas, el tempo y la tonalidad"></td>
  </tr>
</table>

<p align="center">
  <img src="docs/partitura.png" alt="Partitura generada a partir del audio" width="390"><br>
  <em>3. Llévate el MIDI o la partitura</em>
</p>

## Contenido

- [Funciones](#funciones)
- [Cómo usarlo](#cómo-usarlo)
- [Consejos para un mejor resultado](#consejos-para-un-mejor-resultado)
- [Ajustes](#ajustes)
- [Privacidad](#privacidad)
- [Cómo funciona](#cómo-funciona)
- [Desarrollo](#desarrollo)
- [Publicación](#publicación)
- [Créditos y licencia](#créditos-y-licencia)

## Funciones

### Entrada

| | |
|---|---|
| **Audio** | MP3, WAV, FLAC, M4A y OGG, según lo que admita el navegador |
| **Video** | MP4, MOV, WebM y MKV: se usa solo el audio |
| **Micrófono** | Graba una melodía y conviértela al momento |
| **Música libre** | Busca y carga grabaciones de [Internet Archive](https://archive.org) sin salir de la app |
| **Compartir** | Con la app instalada en Android, recibe archivos desde el botón «Compartir» |
| **Lotes** | Varios archivos a la vez, descargados juntos en un ZIP |

### Conversión

- Detección de varias notas simultáneas
- Separación de la canción en **voz, bajo, batería y resto**, cada uno en su pista
- Reconocimiento del **instrumento**
- Batería con **bombo, caja, platillo, tom y crash**
- Detección de **tempo, tonalidad y afinación**
- Uso de varios núcleos del procesador para terminar antes

### Edición y escucha

- Piano roll editable: agregar, mover, alargar, borrar, deshacer y rehacer
- Selección de **varias notas** para moverlas, borrarlas o cambiarlas juntas
- **Transposición** de toda la canción, hasta una octava arriba o abajo
- Escucha el MIDI, el original o ambos a la vez
- Bucle de un fragmento y velocidad al 75 % o 50 % para comparar

### Salida

- Archivo **`.mid`**
- Partitura en **MusicXML**, en 4/4, 3/4, 2/4 o 6/8, con tresillos
- **PDF**, al imprimir la partitura

### Además

- Guarda tu último trabajo en el navegador
- Se instala como aplicación y funciona sin internet
- Disponible en español e inglés

## Cómo usarlo

1. Abre **[kadmiel.cl/MidiMagic](https://kadmiel.cl/MidiMagic/)**.
2. Elige un archivo, graba con el micrófono o busca música libre.
3. Marca sobre la onda el fragmento que te interesa.
4. Elige **una sola pista** (rápido) o **separar pistas** (lento) y pulsa **Convertir a MIDI**.
5. Escucha, ajusta la sensibilidad o el perfil y corrige las notas que haga falta.
6. Descarga el `.mid` o la partitura.

> [!TIP]
> Para instalarla en el teléfono, abre el menú del navegador y elige **Instalar aplicación** o **Añadir a pantalla de inicio**.

### Límites

| Límite | Valor |
|---|---|
| Duración por conversión | 10 minutos |
| Audio que se lee de un video | Primeros 30 minutos |
| Descarga al separar pistas por primera vez | Unos 40 MB |

## Consejos para un mejor resultado

Ninguna conversión automática de audio a MIDI es perfecta. MidiMagic rinde mejor cuando:

- Suenan **pocos instrumentos** a la vez.
- La grabación es **limpia**, sin ruido ni mucha reverberación.
- Eliges el **perfil** que corresponde a tu material.
- En canciones completas, **separas las pistas**.

| Perfil | Úsalo para |
|---|---|
| General | El punto de partida |
| Melodía | Canto, silbido o instrumentos de una sola nota |
| Piano | Piano solo |
| Guitarra | Acordes de hasta seis notas |
| Cuerdas | Notas largas y ligadas |
| Canción con batería o ruido | Mezclas completas o grabaciones sucias |

## Ajustes

La **sensibilidad** está siempre a la vista. En **Ajustes avanzados** hay más control:

| Grupo | Ajustes |
|---|---|
| **Faltan o sobran notas** | Claridad del ataque, filtro de armónicos, notas simultáneas, volumen y duración mínimos, nota más grave y más aguda |
| **Ritmo y duración** | Unir notas cortadas, sostener, tempo, grilla, ajuste al compás, tipo de compás |
| **Expresión y tonalidad** | Transposición, dinámica, vibrato y deslizamientos, tonalidad, notas fuera de la tonalidad |
| **Limpieza y afinación** | Reducción de ruido y percusión, corrección de afinación |

## Privacidad

- **Tu audio se procesa en tu equipo.** No se envía a ningún servidor.
- Los modelos se descargan desde el mismo sitio de la app y quedan guardados en el navegador.
- El último trabajo se guarda localmente (IndexedDB) y puedes descartarlo.
- Solo al usar **Buscar música libre** la app se conecta con `archive.org`.

> [!IMPORTANT]
> La licencia de cada grabación de Internet Archive la indica quien la subió y a veces está mal puesta. Revísala en la página original antes de publicar algo, y convierte solo material que tengas derecho a usar.

## Cómo funciona

```mermaid
flowchart LR
    A[Audio, video<br>o micrófono] --> B[Decodificación]
    B --> C{¿Separar pistas?}
    C -- Sí --> D[Spleeter<br>voz · bajo · batería · resto]
    C -- No --> E[Basic Pitch<br>detección de notas]
    D --> E
    E --> F[Filtro de notas<br>propio]
    F --> G[Tempo · tonalidad<br>afinación]
    G --> H[Piano roll<br>editable]
    H --> I[MIDI · MusicXML · PDF]
```

El reconocimiento de instrumentos lo hace **YAMNet**. Todos los modelos corren con **TensorFlow.js sobre WebAssembly**, en Web Workers para que la página no se congele.

### Precisión

Sobre Basic Pitch hay un pequeño filtro entrenado para este proyecto. En 40 piezas de prueba que no vio al entrenarse:

| Medida | Antes | Con las mejoras |
|---|---|---|
| Notas encontradas (*recall*) | 64 % | **73 %** |
| Notas correctas (*precision*) | 75 % | **82 %** |

Con grabaciones reales el resultado depende mucho del material. En [training](training/README.md) está cómo se prepararon los modelos.

La batería usa un clasificador propio. Entrenado con un banco de sonidos y medido con otro que no conocía:

| Pieza | Notas encontradas | Notas correctas |
|---|---|---|
| Bombo | 97 % | 89 % |
| Caja | 84 % | 82 % |
| Platillo | 61 % | 98 % |
| Tom | 71 % | 54 % |
| Crash | 61 % | 98 % |

Son baterías sintetizadas desde bancos de sonidos, sin separación de pistas: en una canción real se equivoca más.

### Tecnologías

[Astro](https://astro.build) · [TensorFlow.js](https://www.tensorflow.org/js) · [Basic Pitch](https://github.com/spotify/basic-pitch-ts) · [YAMNet](https://github.com/tensorflow/models/tree/master/research/audioset/yamnet) · [Spleeter](https://github.com/deezer/spleeter) · [Mediabunny](https://github.com/Vanilagy/mediabunny) · [OpenSheetMusicDisplay](https://opensheetmusicdisplay.org) · [@tonejs/midi](https://github.com/Tonejs/Midi) · [fflate](https://github.com/101arrowz/fflate)

## Desarrollo

Necesitas **Node.js 22.12** o superior.

```bash
git clone https://github.com/gbrss/MidiMagic.git
cd MidiMagic
npm install
npm run dev
```

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm test` | Pruebas, incluidas piezas con notas conocidas |
| `npm run build` | Compila en `dist/` |
| `npm run preview` | Sirve la versión compilada |

Las pruebas fallan si la conversión empeora. GitHub Actions las ejecuta, junto con la compilación, en cada *push* y *pull request*.

### Estructura

```text
src/
├── app/           Lógica: conversión, notas, piano roll, partitura, traducciones
├── components/    Interfaz
└── pages/         Español (/) e inglés (/en/)
public/            Modelos, sonidos, iconos y manifiesto
scripts/           Copia del modelo y generación del service worker
tests/             Pruebas con audios de referencia
training/          Preparación y entrenamiento de los modelos
cloudflare/        Worker que publica la app en kadmiel.cl
hosting/           Archivos de la raíz del sitio en Cloudflare Pages
```

### Contribuir

Los reportes y mejoras son bienvenidos. Abre un [issue](https://github.com/gbrss/MidiMagic/issues) o envía un *pull request* y revisa que `npm test` pase. Los textos de la interfaz se escriben en español y se traducen en `src/app/en.js`.

## Publicación

El sitio es estático y está en **Cloudflare Pages**, que publica cada cambio de `main`.

| Opción | Valor |
|---|---|
| Comando de compilación | `npm run build` |
| Carpeta de salida | `dist` |
| `SITE_URL` | Dominio final, para la vista previa al compartir (por defecto `https://kadmiel.cl`) |

La app queda en la subcarpeta `/MidiMagic/`. En kadmiel.cl la muestra el Worker de [cloudflare/worker.js](cloudflare/worker.js).

## Créditos y licencia

El código de MidiMagic se publica con licencia **[MIT](LICENSE)**. Los modelos, sonidos y bibliotecas de terceros conservan sus propias licencias: Basic Pitch (Spotify), YAMNet (Google), Spleeter (Deezer), los sonidos FluidR3 GM (CC BY 3.0), Mediabunny (MPL 2.0) y otros. El detalle está en los [avisos de terceros](THIRD_PARTY_NOTICES.md).

---

<div align="center">

Hecho en Chile 🇨🇱 por **[Kadmiel](https://kadmiel.cl)** · [Más software libre](https://kadmiel.cl/software-libre)

</div>
