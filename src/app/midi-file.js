import { Midi } from '@tonejs/midi';
import { byId } from './instruments.js';

const BEND = 8192 / 2;

const overlaps = (note, others) =>
  others.some((o) => o !== note && o.time < note.time + note.duration - 0.03 && o.time + o.duration > note.time + 0.03);

// Cada pista usa su propio canal; la batería siempre va en el 10.
export function buildMidi({ tracks, notes, bpm, shift = 0, expression = false, meter = '4/4' }) {
  const midi = new Midi();
  midi.header.setTempo(bpm);
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: meter.split('/').map(Number) });
  let channel = 0;
  for (const { id, name, instrument } of tracks) {
    const own = notes.filter((n) => n.track === id);
    if (!own.length) continue;
    const track = midi.addTrack();
    track.name = name;
    if (id === 'drums') track.channel = 9;
    else {
      track.channel = channel++;
      if (channel === 9) channel++;
      track.instrument.number = byId(instrument).program;
    }
    for (const n of own) {
      track.addNote({ midi: n.midi, time: n.time + shift, duration: n.duration, velocity: n.velocity });
      if (!expression || !n.bends || overlaps(n, own)) continue;
      n.bends.forEach((bend, i) => {
        track.addPitchBend({ time: n.time + shift + (i * n.duration) / n.bends.length, value: Math.round(bend * BEND) });
      });
      track.addPitchBend({ time: n.time + shift + n.duration, value: 0 });
    }
  }
  return midi.toArray();
}
