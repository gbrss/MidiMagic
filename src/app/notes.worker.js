// Convierte la salida del modelo en notas. Corre aparte para no congelar la página.
import { outputToNotesPoly, noteFramesToTime } from '@spotify/basic-pitch/esm/toMidi.js';

let data = null;

self.onmessage = ({ data: msg }) => {
  if (msg.type === 'load') {
    data = msg;
    return;
  }
  const { id, onset, frame, minFrames } = msg;
  const notes = noteFramesToTime(outputToNotesPoly(data.frames, data.onsets, onset, frame, minFrames))
    .map((n) => ({
      midi: n.pitchMidi,
      time: Math.max(0, n.startTimeSeconds),
      duration: n.durationSeconds,
      velocity: Math.min(1, Math.max(0.05, n.amplitude)),
    }))
    .sort((a, b) => a.time - b.time);
  self.postMessage({ id, notes });
};
