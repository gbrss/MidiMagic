# Cómo se prepararon los modelos

La app no necesita nada de esta carpeta para funcionar. Sirve para reproducir o mejorar los archivos que usa.

```bash
pip install numpy scipy librosa scikit-learn tensorflow-cpu ai-edge-litert
npm install
```

**Filtro de notas** (`src/app/note-filter.weights.js`). Se entrena con piezas sintéticas de notas conocidas:

```bash
python training/make_dataset.py /tmp/piezas 440
npx vite-node training/dump_features.mjs /tmp/piezas
python training/train_filter.py /tmp/piezas                                             # mide, sin guardar
python training/train_filter.py /tmp/piezas --guardar src/app/note-filter.weights.js
npm test
```

Los pesos publicados usan además 85 piezas más simples, de una versión anterior del generador, así que al reentrenar los números cambian un poco. Si se cambia `src/app/features.js` hay que repetir todo desde `dump_features.mjs`.

**Clasificador de batería** (`src/app/drums.weights.js`). Se entrena con fragmentos tocados por un banco SF2 y se mide con otro. Necesita `fluidsynth`, `mido` y dos bancos (en Ubuntu: `fluid-soundfont-gm` y `timgm6mb-soundfont`):

```bash
python training/make_drums.py /tmp/bat 1200 /usr/share/sounds/sf2/FluidR3_GM.sf2
python training/make_drums.py /tmp/bat-examen 150 /usr/share/sounds/sf2/TimGM6mb.sf2 5000
npx vite-node training/dump_drums.mjs /tmp/bat
npx vite-node training/dump_drums.mjs /tmp/bat-examen
python training/train_drums.py /tmp/bat /tmp/bat-examen --guardar src/app/drums.weights.js
```

**Reconocimiento de instrumentos** (`public/yamnet/`): `export_yamnet.py`.

**Separación de pistas** (`public/separate/`): `export_spleeter.py`.
