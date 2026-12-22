# MidiMagic

Convierte audio a MIDI en el navegador. Gratis y de código abierto. Úsalo en [kadmiel.cl/MidiMagic](https://kadmiel.cl/MidiMagic/). El audio no se sube a ningún servidor.

## Funciones

- Cargar uno o varios archivos MP3, WAV, FLAC, M4A u OGG (según lo que admita el navegador), o grabar con el micrófono
- Buscar y cargar música con licencia libre de [Internet Archive](https://archive.org)
- Cargar videos MP4, MOV, WebM o MKV: se usa solo su audio
- Con la app instalada en Android, recibir archivos desde el botón «Compartir»
- Separar la canción en voz, bajo, batería y resto, cada uno en su pista
- Detectar el instrumento, el tempo, la tonalidad y la afinación
- Perfiles y ajustes avanzados: ataque, armónicos, notas simultáneas, compás, dinámica, vibrato y limpieza de ruido
- Piano roll editable, con bucle y velocidad reducida para comparar con el original
- Descargar `.mid` o partitura (MusicXML, o PDF al imprimir)
- Guardado automático en el navegador, uso sin internet y versión en inglés

Funciona mejor con pocos instrumentos a la vez.

## Desarrollo

```bash
npm install
npm run dev
npm test
```

Las pruebas convierten piezas con notas conocidas y fallan si la conversión empeora. En [training](training) está cómo se prepararon los modelos.

## Publicar en Cloudflare Pages

- Comando de compilación: `npm run build`
- Carpeta de salida: `dist`
- Variable `SITE_URL`: el dominio final (se usa en la vista previa al compartir el enlace)

La app queda en la subcarpeta `/MidiMagic/`. En kadmiel.cl la muestra el Worker de [cloudflare/worker.js](cloudflare/worker.js).

## Licencia

[MIT](LICENSE). Usa Basic Pitch de Spotify, YAMNet de Google y Spleeter de Deezer; ver [avisos de terceros](THIRD_PARTY_NOTICES.md).
