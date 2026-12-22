// Escribe una partitura MusicXML. Cada pista usa clave de sol y de fa; las notas se llevan a semicorcheas o tresillos.
import { KEYS } from './theory.js';

// Unidades por negra: 12 permite escribir semicorcheas (3) y tresillos de corchea (4).
const DIVISIONS = 12;
const TYPES = [[48, 'whole', 0], [36, 'half', 1], [24, 'half', 0], [18, 'quarter', 1], [12, 'quarter', 0], [9, 'eighth', 1], [6, 'eighth', 0], [3, '16th', 0]];
const METERS = { '4/4': [4, 4], '3/4': [3, 4], '2/4': [2, 4], '6/8': [6, 8] };
export const quartersPerBar = (meter) => {
  const [beats, type] = METERS[meter] ?? METERS['4/4'];
  return (beats * 4) / type;
};
const SHARPS = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const FLATS = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
const DRUM_STEPS = { 36: ['F', 4, 'normal'], 38: ['C', 5, 'normal'], 42: ['G', 5, 'x'], 45: ['D', 5, 'normal'], 49: ['A', 5, 'x'] };
const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function fifthsOf(keyId) {
  const key = KEYS.find((k) => k.id === keyId);
  if (!key) return 0;
  const major = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12;
  const sharps = (major * 7) % 12;
  return sharps > 6 ? sharps - 12 : sharps;
}

// Negras que se escriben con tresillos: aquellas donde los ataques calzan claramente mejor en tercios que en cuartos.
function findTriplets(positions) {
  const beats = new Map();
  for (const at of positions) {
    const beat = Math.floor((at + 1) / DIVISIONS);
    const error = beats.get(beat) ?? { straight: 0, triplet: 0 };
    error.straight += Math.abs(at - Math.round(at / 3) * 3);
    error.triplet += Math.abs(at - Math.round(at / 4) * 4);
    beats.set(beat, error);
  }
  return new Set([...beats].filter(([, e]) => e.straight > 0.7 && e.triplet < e.straight * 0.5).map(([beat]) => beat));
}

function snap(at, triplets) {
  const grid = triplets.has(Math.floor((at + 1) / DIVISIONS)) ? 4 : 3;
  return Math.max(0, Math.round(at / grid) * grid);
}

// Junta en un acorde lo que empieza a la vez; cada acorde dura hasta el siguiente.
function toChords(notes, step, shift, triplets) {
  const groups = new Map();
  for (const n of notes) {
    const start = snap((n.time + shift) / step, triplets);
    const shortest = triplets.has(Math.floor(start / DIVISIONS)) ? 4 : 3;
    const end = Math.max(start + shortest, snap((n.time + n.duration + shift) / step, triplets));
    const group = groups.get(start) ?? { start, end, pitches: new Set() };
    group.end = Math.max(group.end, end);
    group.pitches.add(n.midi);
    groups.set(start, group);
  }
  const sorted = [...groups.values()].sort((a, b) => a.start - b.start);
  sorted.forEach((c, i) => (c.end = Math.min(c.end, sorted[i + 1]?.start ?? c.end)));
  return sorted;
}

// Divide un tramo en figuras. Dentro de una negra con tresillos, las figuras no salen de ella.
function split(from, to, triplets) {
  const parts = [];
  let at = from;
  while (at < to) {
    const beat = Math.floor(at / DIVISIONS);
    let part;
    if (triplets.has(beat)) {
      const size = Math.min(to, (beat + 1) * DIVISIONS) - at;
      part =
        size === DIVISIONS
          ? { size, type: 'quarter', dots: 0 }
          : { size, type: size === 8 ? 'quarter' : 'eighth', dots: 0, triplet: true, opens: at % DIVISIONS === 0, closes: (at + size) % DIVISIONS === 0 };
    } else {
      let limit = to;
      for (let b = beat + 1; b * DIVISIONS < to; b++) {
        if (triplets.has(b)) {
          limit = b * DIVISIONS;
          break;
        }
      }
      const [size, type, dots] = TYPES.find(([value]) => value <= limit - at);
      part = { size, type, dots };
    }
    parts.push(part);
    at += part.size;
  }
  return parts;
}

function pitchTag(midi, flats, drums) {
  if (drums) {
    const [step, octave] = DRUM_STEPS[midi] ?? ['A', 4];
    return `<unpitched><display-step>${step}</display-step><display-octave>${octave}</display-octave></unpitched>`;
  }
  const [step, alter] = (flats ? FLATS : SHARPS)[midi % 12];
  return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${Math.floor(midi / 12) - 1}</octave></pitch>`;
}

// Contenido de un compás para un pentagrama.
function writeStaff(chords, measure, size, { staff, voice, flats, drums, triplets }) {
  const from = measure * size;
  const to = from + size;
  let xml = '';
  let at = from;
  const tail = (part) =>
    `<type>${part.type}</type>${'<dot/>'.repeat(part.dots)}${part.triplet ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : ''}`;
  const bracket = (part) => `${part.opens ? '<tuplet type="start"/>' : ''}${part.closes ? '<tuplet type="stop"/>' : ''}`;
  const notations = (marks) => (marks ? `<notations>${marks}</notations>` : '');
  const place = `<staff>${staff}</staff>`;
  const rest = (start, end) => {
    for (const part of split(start, end, triplets)) {
      xml += `<note><rest/><duration>${part.size}</duration><voice>${voice}</voice>${tail(part)}${place}${notations(bracket(part))}</note>`;
    }
  };
  for (const chord of chords) {
    if (chord.end <= from || chord.start >= to) continue;
    const start = Math.max(from, chord.start);
    const end = Math.min(to, chord.end);
    rest(at, start);
    let position = start;
    for (const part of split(start, end, triplets)) {
      const stop = !drums && position > chord.start;
      const go = !drums && position + part.size < chord.end;
      [...chord.pitches].sort((a, b) => a - b).forEach((midi, i) => {
        const ties = `${stop ? '<tie type="stop"/>' : ''}${go ? '<tie type="start"/>' : ''}`;
        const marks = `${stop ? '<tied type="stop"/>' : ''}${go ? '<tied type="start"/>' : ''}${i ? '' : bracket(part)}`;
        const head = drums && DRUM_STEPS[midi]?.[2] === 'x' ? '<notehead>x</notehead>' : '';
        xml += `<note>${i ? '<chord/>' : ''}${pitchTag(midi, flats, drums)}<duration>${part.size}</duration>${ties}<voice>${voice}</voice>${tail(part)}${head}${place}${notations(marks)}</note>`;
      });
      position += part.size;
    }
    at = end;
  }
  rest(at, to);
  return xml;
}

export function buildMusicXml({ title, tracks, notes, bpm, key, shift = 0, meter = '4/4' }) {
  const step = 60 / bpm / DIVISIONS;
  const [beats, beatType] = METERS[meter] ?? METERS['4/4'];
  const size = quartersPerBar(meter) * DIVISIONS;
  const triplets = beatType === 8 ? new Set() : findTriplets(notes.map((n) => (n.time + shift) / step));
  const fifths = fifthsOf(key);
  const flats = fifths < 0;
  const used = tracks.map((t) => ({ ...t, notes: notes.filter((n) => n.track === t.id) })).filter((t) => t.notes.length);
  const last = Math.max(0, ...notes.map((n) => Math.ceil((n.time + n.duration + shift) / step)));
  const measures = Math.max(1, Math.ceil(last / size));
  const list = used.map((t, i) => `<score-part id="P${i + 1}"><part-name>${escape(t.name)}</part-name></score-part>`).join('');
  const parts = used.map((track, p) => {
    const drums = track.id === 'drums';
    const all = [track.notes.filter((n) => drums || n.midi >= 60), drums ? [] : track.notes.filter((n) => n.midi < 60)];
    const clefs = ['G2', 'F4'];
    const staves = all.map((own, i) => ({ chords: toChords(own, step, shift, triplets), clef: drums ? 'percussion' : clefs[i] })).filter((s) => s.chords.length);
    let xml = '';
    for (let m = 0; m < measures; m++) {
      xml += `<measure number="${m + 1}">`;
      if (!m) {
        const clef = (s, i) =>
          `<clef number="${i + 1}">${s.clef === 'percussion' ? '<sign>percussion</sign>' : `<sign>${s.clef[0]}</sign><line>${s.clef[1]}</line>`}</clef>`;
        xml += `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${drums ? 0 : fifths}</fifths></key><time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time><staves>${staves.length}</staves>${staves.map(clef).join('')}</attributes>`;
        if (!p) {
          xml += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(bpm)}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
        }
      }
      staves.forEach((s, i) => {
        if (i) xml += `<backup><duration>${size}</duration></backup>`;
        xml += writeStaff(s.chords, m, size, { staff: i + 1, voice: i + 1, flats, drums, triplets });
      });
      xml += '</measure>';
    }
    return `<part id="P${p + 1}">${xml}</part>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>${escape(title)}</work-title></work><identification><encoding><software>MidiMagic</software></encoding></identification><part-list>${list}</part-list>${parts.join('')}</score-partwise>`;
}
