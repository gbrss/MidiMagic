# MidiMagic

Convierte audio a MIDI en el navegador. Gratis y de código abierto. El audio no se sube a ningún servidor.

## Funciones

- Cargar MP3, WAV, FLAC, M4A u OGG (según lo que admita el navegador), o grabar con el micrófono
- Elegir el fragmento a convertir (hasta 10 minutos)
- Perfiles y ajustes avanzados: ataque, armónicos, notas simultáneas, unión, tempo, compás, dinámica, tonalidad, afinación y limpieza de ruido
- Editar notas en el piano roll: mover, estirar, agregar, borrar y deshacer
- Detección del instrumento, que se puede corregir y queda guardado en el `.mid`
- Filtro que descarta armónicos y ruido
- Piano roll y reproducción del original, del MIDI o de ambos
- Descargar el archivo `.mid`

Funciona mejor con un instrumento a la vez.

## Desarrollo

```bash
npm install
npm run dev
```

## Publicar en Cloudflare Pages

- Comando de compilación: `npm run build`
- Carpeta de salida: `dist`
- Variable `SITE_URL`: la dirección final del sitio (se usa en la vista previa al compartir el enlace)

## Licencia

[MIT](LICENSE). Usa [Basic Pitch](https://github.com/spotify/basic-pitch-ts) de Spotify (Apache 2.0); ver [avisos de terceros](THIRD_PARTY_NOTICES.md).
