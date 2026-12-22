// Convierte las notas candidatas en el resultado final según los ajustes. No modifica las candidatas.
import { inheritVoices } from './tracks.js';
import { detectKey, detectPhase, detectTempo, scaleOf } from './theory.js';

const HARMONICS = [12, 19, 24, 28, 31];
const end = (n) => n.time + n.duration;

// Quita notas que suenan sobre un armónico de otra más grave y más fuerte.
function dropHarmonics(notes, strength) {
  if (!strength) return notes;
  return notes.filter(
    (n) =>
      !notes.some(
        (low) =>
          HARMONICS.includes(n.midi - low.midi) &&
          low.time <= n.time + 0.06 &&
          end(low) > n.time + 0.05 &&
          n.velocity * (0.5 + 0.5 * n.score) < low.velocity * strength,
      ),
  );
}

// Una misma nota no puede sonar dos veces a la vez: la primera termina donde empieza la siguiente.
function cutOverlaps(notes) {
  const next = new Map();
  const out = [...notes];
  for (let i = out.length - 1; i >= 0; i--) {
    const limit = next.get(out[i].midi) ?? Infinity;
    next.set(out[i].midi, out[i].time);
    if (end(out[i]) > limit) out[i] = { ...out[i], duration: limit - out[i].time };
  }
  return out;
}

// Une notas iguales separadas por un corte breve, salvo que la segunda tenga un ataque claro,
// y absorbe los saltos de un semitono que produce el vibrato.
function joinNotes(notes, gap) {
  if (!gap) return notes;
  const out = [];
  for (const note of notes) {
    const prev = out.findLast((p) => p.midi === note.midi && note.time - end(p) <= gap && note.time >= p.time);
    if (prev && note.attack < 0.65) {
      prev.duration = Math.max(end(prev), end(note)) - prev.time;
      prev.velocity = Math.max(prev.velocity, note.velocity);
      prev.score = Math.max(prev.score, note.score);
      prev.attack = Math.max(prev.attack, note.attack);
    } else out.push({ ...note });
  }
  return out.filter(
    (n) =>
      n.duration > 0.15 ||
      n.attack > 0.65 ||
      !out.some((o) => Math.abs(o.midi - n.midi) === 1 && o.duration > 2 * n.duration && o.time <= end(n) + 0.03 && end(o) >= n.time - 0.03),
  );
}

function limitVoices(notes, max, minimum) {
  if (!max) return notes;
  const power = (n) => n.velocity * (0.3 + n.score);
  const active = [];
  const out = [];
  for (const source of notes) {
    const note = { ...source };
    for (let i = active.length - 1; i >= 0; i--) if (end(active[i]) <= note.time) active.splice(i, 1);
    out.push(note);
    active.push(note);
    while (active.length > max) {
      // Una nota que ya está terminando cede su lugar; si no, sale la más débil.
      const fading = active.filter((n) => n !== note && end(n) - note.time < 0.12);
      const weakest = (fading.length ? fading : active).reduce((a, b) => (power(b) < power(a) ? b : a));
      active.splice(active.indexOf(weakest), 1);
      weakest.duration = weakest === note ? 0 : Math.min(weakest.duration, note.time - weakest.time);
    }
  }
  return out.filter((n) => n.duration >= minimum);
}

function stretch(notes, factor) {
  if (factor === 1) return notes;
  return notes.map((n, i) => {
    let duration = n.duration * factor;
    const next = factor > 1 && notes.find((m, j) => j > i && m.midi === n.midi && m.time > n.time);
    if (next) duration = Math.min(duration, Math.max(n.duration, next.time - n.time - 0.01));
    return { ...n, duration };
  });
}

function quantize(notes, step, phase, amount) {
  if (!amount) return notes;
  const snap = (t) => phase + Math.round((t - phase) / step) * step;
  const seen = new Set();
  return notes
    .map((n) => {
      const time = Math.max(0, n.time + (snap(n.time) - n.time) * amount);
      const length = Math.max(step, Math.round(n.duration / step) * step);
      return { ...n, time, duration: n.duration + (length - n.duration) * amount };
    })
    .filter((n) => {
      const id = `${n.midi}@${n.time.toFixed(3)}`;
      return !seen.has(id) && seen.add(id);
    });
}

function applyScale(notes, scale, action) {
  if (!scale) return notes;
  const inside = (midi) => scale.has(((midi % 12) + 12) % 12);
  if (action === 'remove') return notes.filter((n) => inside(n.midi));
  if (action === 'move') return notes.map((n) => (inside(n.midi) ? n : { ...n, midi: inside(n.midi - 1) ? n.midi - 1 : n.midi + 1 }));
  return notes.map((n) => (inside(n.midi) ? n : { ...n, outside: action === 'mark' }));
}

function dynamics(notes, amount) {
  if (amount === 1 || !notes.length) return notes;
  const mean = notes.reduce((sum, n) => sum + n.velocity, 0) / notes.length;
  return notes.map((n) => ({ ...n, velocity: Math.min(1, Math.max(0.05, mean + (n.velocity - mean) * amount)) }));
}

function filterTrack(track, settings) {
  const s = inheritVoices(track.id, settings);
  const threshold = 0.8 - 0.0075 * s.sensitivity;
  const minimum = s.minlen / 1000;
  const sorted = [...track.notes].sort((a, b) => a.time - b.time);
  if (track.id === 'drums') return sorted.filter((n) => n.score > threshold && n.velocity * 100 >= s.volume);
  let notes = sorted.filter(
    (n) => n.score > threshold && n.midi >= s.low && n.midi <= s.high && n.attack * 100 >= s.attack && n.velocity * 100 >= s.volume,
  );
  notes = dropHarmonics(notes, s.harmonics / 100);
  notes = joinNotes(cutOverlaps(notes), s.join / 1000);
  notes = notes.filter((n) => n.duration >= minimum);
  return limitVoices(notes, s.voices, minimum);
}

// Sube o baja las notas en semitonos. La batería no tiene altura, así que no cambia.
export const transposeNotes = (notes, semitones) =>
  semitones ? notes.map((n) => (n.track === 'drums' ? n : { ...n, midi: Math.max(0, Math.min(127, n.midi + semitones)) })) : notes;

// Tempo y tonalidad se calculan con todas las pistas juntas. Devuelve también lo detectado, para mostrarlo.
export function processTracks(tracks, s) {
  let groups = tracks.map((track) => ({ drums: track.id === 'drums', notes: filterTrack(track, s) }));
  const pitched = groups.filter((g) => !g.drums).flatMap((g) => g.notes);
  const key = s.key === 'auto' ? detectKey(pitched) : s.key;
  const everything = groups.flatMap((g) => g.notes);
  const tempo = detectTempo(everything);
  const bpm = s.bpm || tempo?.bpm || 120;
  const division = Number(s.grid);
  const phase = everything.length ? detectPhase(everything, bpm, division) : 0;
  groups = groups.map(({ drums, notes }) => {
    let out = drums ? notes : applyScale(notes, scaleOf(key), s.scale);
    out = quantize(out, 60 / bpm / division, phase, s.quantize / 100);
    if (!drums) out = stretch(out, s.sustain / 100);
    return dynamics(out, s.dynamics / 100);
  });
  const notes = groups.flat().sort((a, b) => a.time - b.time);
  return { notes, key, bpm, phase, tempoSure: tempo?.sure ?? false };
}
