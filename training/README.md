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

**Reconocimiento de instrumentos** (`public/yamnet/`): `export_yamnet.py`.

**Separación de pistas** (`public/separate/`): `export_spleeter.py`.
