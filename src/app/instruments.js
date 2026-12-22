// Instrumentos disponibles: programa General MIDI, sonidos para escuchar y etiquetas de YAMNet que los delatan.
// `solo` indica un instrumento que solo se elige si el modelo está muy seguro; si no, gana su familia.
export const INSTRUMENTS = [
  { id: 'piano', name: 'Piano', program: 0, sound: 'acoustic_grand_piano', tags: ['Piano', 'Electric piano', 'Keyboard (musical)', 'Harpsichord'] },
  { id: 'epiano', name: 'Piano eléctrico', program: 4, sound: 'electric_piano_1', tags: [] },
  { id: 'organ', name: 'Órgano', program: 19, sound: 'church_organ', sustain: true, tags: ['Organ', 'Electronic organ', 'Hammond organ'] },
  { id: 'accordion', name: 'Acordeón', program: 21, sound: 'accordion', sustain: true, tags: ['Accordion', 'Harmonica'] },
  { id: 'guitar', name: 'Guitarra acústica', program: 24, sound: 'acoustic_guitar_nylon', tags: ['Acoustic guitar', 'Guitar', 'Strum', 'Plucked string instrument', 'Ukulele', 'Mandolin', 'Banjo'] },
  { id: 'eguitar', name: 'Guitarra eléctrica', program: 30, sound: 'distortion_guitar', sustain: true, tags: ['Electric guitar', 'Steel guitar, slide guitar'] },
  { id: 'bass', name: 'Bajo', program: 33, sound: 'electric_bass_finger', tags: ['Bass guitar'] },
  { id: 'strings', name: 'Cuerdas', program: 48, sound: 'string_ensemble_1', sustain: true, tags: ['Bowed string instrument', 'String section', 'Violin, fiddle', 'Cello', 'Orchestra', 'Pizzicato'] },
  { id: 'violin', name: 'Violín', program: 40, sound: 'violin', sustain: true, solo: 'strings', tags: ['Violin, fiddle'] },
  { id: 'cello', name: 'Violonchelo', program: 42, sound: 'cello', sustain: true, solo: 'strings', tags: ['Cello'] },
  { id: 'choir', name: 'Coro o voz', program: 52, sound: 'choir_aahs', sustain: true, tags: ['Choir', 'Singing', 'Humming'] },
  { id: 'trumpet', name: 'Trompeta', program: 56, sound: 'trumpet', sustain: true, tags: ['Trumpet', 'Trombone'] },
  { id: 'horn', name: 'Corno francés', program: 60, sound: 'french_horn', sustain: true, tags: ['French horn'] },
  { id: 'sax', name: 'Saxofón', program: 65, sound: 'alto_sax', sustain: true, tags: ['Saxophone'] },
  { id: 'clarinet', name: 'Clarinete', program: 71, sound: 'clarinet', sustain: true, tags: ['Clarinet'] },
  { id: 'flute', name: 'Flauta', program: 73, sound: 'flute', sustain: true, tags: ['Flute'] },
  { id: 'harp', name: 'Arpa', program: 46, sound: 'orchestral_harp', tags: ['Harp', 'Zither'] },
  { id: 'mallets', name: 'Vibráfono o campanas', program: 11, sound: 'vibraphone', tags: ['Vibraphone', 'Glockenspiel', 'Marimba, xylophone', 'Mallet percussion'] },
  { id: 'pad', name: 'Sintetizador', program: 89, sound: 'pad_2_warm', sustain: true, tags: ['Synthesizer', 'Theremin'] },
];

export const DRUM_KIT = { id: 'drums', name: 'Batería', program: 0 };
export const byId = (id) => (id === 'drums' ? DRUM_KIT : INSTRUMENTS.find((i) => i.id === id));

const SOLO_SCORE = 0.5;
const SURE_SCORE = 0.03;

// Recibe el puntaje de cada etiqueta y devuelve el instrumento más probable.
export function pickInstrument(scores, labels) {
  const score = (i) => Math.max(0, ...i.tags.map((t) => scores[labels.indexOf(t)] || 0));
  let best = INSTRUMENTS.filter((i) => !i.solo).reduce((a, b) => (score(b) > score(a) ? b : a));
  const value = score(best);
  const soloist = INSTRUMENTS.filter((i) => i.solo === best.id && score(i) > SOLO_SCORE).sort((a, b) => score(b) - score(a))[0];
  if (soloist) best = soloist;
  return { id: best.id, sure: value >= SURE_SCORE, score: value };
}
