// Definición de los ajustes: de aquí salen los controles de la página, los valores iniciales y los perfiles.
import { KEYS, keyName } from './theory.js';

const range = (id, label, min, max, step, value, unit, help) => ({ id, label, type: 'range', min, max, step, value, unit, help });
const select = (id, label, value, options, help) => ({ id, label, type: 'select', value, options, help });

export const BASIC = [
  range('sensitivity', 'Sensibilidad', 0, 100, 5, 60, '%', 'Más alta encuentra más notas; más baja deja solo las seguras.'),
];

export const GROUPS = [
  {
    title: 'Faltan o sobran notas',
    items: [
      range('attack', 'Claridad del ataque', 0, 100, 5, 0, '%', 'Exige que cada nota tenga un inicio marcado.'),
      range('harmonics', 'Filtro de armónicos', 0, 100, 5, 0, '%', 'Quita octavas y quintas fantasma. Muy alto borra notas reales.'),
      range('voices', 'Máximo de notas a la vez', 0, 12, 1, 0, '', '1 para una melodía, 6 para guitarra. 0 es sin límite.'),
      range('volume', 'Volumen mínimo', 0, 80, 5, 0, '%', 'Descarta las notas más débiles.'),
      range('minlen', 'Duración mínima', 30, 500, 10, 60, ' ms', 'Descarta las notas más cortas.'),
      { id: 'low', label: 'Nota más grave', type: 'note', value: 21 },
      { id: 'high', label: 'Nota más aguda', type: 'note', value: 108 },
    ],
  },
  {
    title: 'Ritmo y duración',
    items: [
      range('join', 'Unir notas cortadas', 0, 300, 10, 0, ' ms', 'Junta una nota larga que salió en pedazos y suaviza el vibrato.'),
      range('sustain', 'Sostener notas', 50, 200, 5, 100, '%', 'Acorta o alarga los finales.'),
      { id: 'bpm', label: 'Tempo (BPM)', type: 'bpm', value: 0, help: 'Vacío usa el detectado.' },
      select('grid', 'Grilla', '4', [['1', 'Negras'], ['2', 'Corcheas'], ['3', 'Tresillos'], ['4', 'Semicorcheas'], ['8', 'Fusas']]),
      range('quantize', 'Ajustar al compás', 0, 100, 5, 0, '%', '0 respeta el ritmo original.'),
      select('meter', 'Compás', '4/4', [['4/4', '4/4'], ['3/4', '3/4'], ['2/4', '2/4'], ['6/8', '6/8']], 'Se usa en la partitura y en el archivo MIDI.'),
      { id: 'align', label: 'Calzar con el compás al descargar', type: 'check', value: false, help: 'Mueve el inicio para que los pulsos coincidan con la grilla de tu programa.' },
    ],
  },
  {
    title: 'Expresión y tonalidad',
    items: [
      range('transpose', 'Transponer (semitonos)', -12, 12, 1, 0, '', 'Sube o baja toda la canción. No cambia la batería.'),
      range('dynamics', 'Dinámica', 0, 200, 5, 100, '%', 'Diferencia entre notas suaves y fuertes.'),
      { id: 'expression', label: 'Incluir vibrato y deslizamientos', type: 'check', value: false, help: 'Solo donde suena una nota a la vez en su pista.' },
      select('key', 'Tonalidad', 'auto', [['auto', 'Detectar'], ...KEYS.map((k) => [k.id, (lang) => keyName(k.id, lang)])]),
      select('scale', 'Notas fuera de la tonalidad', 'none', [['none', 'Dejar'], ['mark', 'Marcar en naranja'], ['move', 'Mover a la más cercana'], ['remove', 'Quitar']]),
    ],
  },
  {
    title: 'Limpieza y afinación',
    note: 'Estos cambios necesitan analizar el audio de nuevo.',
    items: [
      range('clean', 'Limpiar ruido y percusión', 0, 100, 5, 0, '%', 'Útil con batería, lluvia o ruido de fondo. Muy alto quita notas reales.'),
      select('tuning', 'Afinación', 'auto', [['auto', 'Corregir si hace falta'], ['off', 'No corregir']], 'Para grabaciones que no están en La 440.'),
    ],
  },
];

// Va en el paso 1, junto al botón de convertir.
export const MODE = select(
  'split',
  'Pistas',
  'no',
  [['no', 'Una sola pista (rápido)'], ['yes', 'Separar voz, bajo, batería y resto (lento)']],
  'Separar sirve para canciones completas. Descarga 40 MB la primera vez y puede tardar varios minutos en un celular.',
);

export const ITEMS = [MODE, ...BASIC, ...GROUPS.flatMap((g) => g.items)];
export const DEFAULTS = Object.fromEntries(ITEMS.map((i) => [i.id, i.value]));
export const ANALYSIS = ['clean', 'tuning', 'split'];

// Los perfiles no tocan el tempo ni la tonalidad, que dependen de cada canción.
export const KEEP = ['bpm', 'key', 'align', 'split', 'expression', 'meter', 'transpose'];
export const PRESETS = [
  { id: 'general', name: 'General', values: {} },
  { id: 'melody', name: 'Melodía (una nota a la vez)', values: { voices: 1, join: 80, harmonics: 50 } },
  { id: 'piano', name: 'Piano', values: { join: 30 } },
  { id: 'guitar', name: 'Guitarra', values: { harmonics: 50, voices: 6, join: 30 } },
  { id: 'strings', name: 'Cuerdas', values: { sensitivity: 70, join: 80, clean: 25 } },
  { id: 'song', name: 'Canción con batería o ruido', values: { clean: 35, harmonics: 30 } },
];
