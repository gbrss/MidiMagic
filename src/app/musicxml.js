// Escribe una partitura MusicXML en 4/4. Cada pista usa clave de sol y de fa; las notas se llevan a semicorcheas.
import { KEYS } from './theory.js';

const DIVISIONS = 4;
const MEASURE = 16;
const TYPES = [[16, 'whole', 0], [12, 'half', 1], [8, 'half', 0], [6, 'quarter', 1], [4, 'quarter', 0], [3, 'eighth', 1], [2, 'eighth', 0], [1, '16th', 0]];
const SHARPS = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
const FLATS = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
const DRUM_STEPS = { 36: ['F', 4, 'normal'], 38: ['C', 5, 'normal'], 42: ['G', 5, 'x'] };
const escape = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function fifthsOf(keyId) {
  const key = KEYS.find((k) => k.id === keyId);
  if (!key) return 0;
  const major = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12;
  const sharps = (major * 7) % 12;
  return sharps > 6 ? sharps - 12 : sharps;
}

// Junta en un acorde lo que empieza a la vez; cada acorde dura hasta el siguiente.
function toChords(notes, step, shift) {
  const groups = new Map();
  for (const n of notes) {
    const start = Math.max(0, Math.round((n.time + shift) / step));
    const end = Math.max(start + 1, Math.round((n.time + n.duration + shift) / step));
    const group = groups.get(start) ?? { start, end, pitches: new Set() };
    group.end = Math.max(group.end, end);
    group.pitches.add(n.midi);
    groups.set(start, group);
  }
  const sorted = [...groups.values()].sort((a, b) => a.start - b.start);
  sorted.forEach((c, i) => (c.end = Math.min(c.end, sorted[i + 1]?.start ?? c.end)));
  return sorted;
}

function split(length) {
  const parts = [];
  while (length > 0) {
    const type = TYPES.find(([size]) => size <= length);
    parts.push(type);
    length -= type[0];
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
function writeStaff(chords, measure, { staff, voice, flats, drums }) {
  const from = measure * MEASURE;
  const to = from + MEASURE;
  let xml = '';
  let at = from;
  const tail = ([, type, dots]) => `<type>${type}</type>${'<dot/>'.repeat(dots)}`;
  const place = `<staff>${staff}</staff>`;
  const rest = (length) => {
    for (const part of split(length)) xml += `<note><rest/><duration>${part[0]}</duration><voice>${voice}</voice>${tail(part)}${place}</note>`;
  };
  for (const chord of chords) {
    if (chord.end <= from || chord.start >= to) continue;
    const start = Math.max(from, chord.start);
    const end = Math.min(to, chord.end);
    rest(start - at);
    let position = start;
    for (const part of split(end - start)) {
      const stop = !drums && position > chord.start;
      const go = !drums && position + part[0] < chord.end;
      [...chord.pitches].sort((a, b) => a - b).forEach((midi, i) => {
        const ties = `${stop ? '<tie type="stop"/>' : ''}${go ? '<tie type="start"/>' : ''}`;
        const marks = `${stop ? '<tied type="stop"/>' : ''}${go ? '<tied type="start"/>' : ''}`;
        const head = drums && DRUM_STEPS[midi]?.[2] === 'x' ? '<notehead>x</notehead>' : '';
        xml += `<note>${i ? '<chord/>' : ''}${pitchTag(midi, flats, drums)}<duration>${part[0]}</duration>${ties}<voice>${voice}</voice>${tail(part)}${head}${place}${marks ? `<notations>${marks}</notations>` : ''}</note>`;
      });
      position += part[0];
    }
    at = end;
  }
  rest(to - at);
  return xml;
}

export function buildMusicXml({ title, tracks, notes, bpm, key, shift = 0 }) {
  const step = 60 / bpm / DIVISIONS;
  const fifths = fifthsOf(key);
  const flats = fifths < 0;
  const used = tracks.map((t) => ({ ...t, notes: notes.filter((n) => n.track === t.id) })).filter((t) => t.notes.length);
  const last = Math.max(0, ...notes.map((n) => Math.ceil((n.time + n.duration + shift) / step)));
  const measures = Math.max(1, Math.ceil(last / MEASURE));
  const list = used.map((t, i) => `<score-part id="P${i + 1}"><part-name>${escape(t.name)}</part-name></score-part>`).join('');
  const parts = used.map((track, p) => {
    const drums = track.id === 'drums';
    const all = [track.notes.filter((n) => drums || n.midi >= 60), drums ? [] : track.notes.filter((n) => n.midi < 60)];
    const clefs = ['G2', 'F4'];
    const staves = all.map((own, i) => ({ chords: toChords(own, step, shift), clef: drums ? 'percussion' : clefs[i] })).filter((s) => s.chords.length);
    let xml = '';
    for (let m = 0; m < measures; m++) {
      xml += `<measure number="${m + 1}">`;
      if (!m) {
        const clef = (s, i) =>
          `<clef number="${i + 1}">${s.clef === 'percussion' ? '<sign>percussion</sign>' : `<sign>${s.clef[0]}</sign><line>${s.clef[1]}</line>`}</clef>`;
        xml += `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${drums ? 0 : fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>${staves.length}</staves>${staves.map(clef).join('')}</attributes>`;
        if (!p) {
          xml += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(bpm)}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
        }
      }
      staves.forEach((s, i) => {
        if (i) xml += `<backup><duration>${MEASURE}</duration></backup>`;
        xml += writeStaff(s.chords, m, { staff: i + 1, voice: i + 1, flats, drums });
      });
      xml += '</measure>';
    }
    return `<part id="P${p + 1}">${xml}</part>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>${escape(title)}</work-title></work><identification><encoding><software>MidiMagic</software></encoding></identification><part-list>${list}</part-list>${parts.join('')}</score-partwise>`;
}
