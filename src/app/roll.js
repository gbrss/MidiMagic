import { noteName } from './theory.js';

const KEYS = 40;
const BLACK = [1, 3, 6, 8, 10];
const SLOP = 5;
const EDGE = 12;

// Piano roll. En modo lectura, tocar mueve el cursor; en modo edición, se seleccionan, arrastran y estiran notas.
export function createRoll(scroll, space, canvas, { onSeek, onSelect, onChange, onAdd }) {
  const g = canvas.getContext('2d');
  let view = { notes: [], length: 1, zoom: 90, bpm: 0, phase: 0, bar: 4, selected: new Set(), editing: false, multi: false, adding: false, colors: {}, loop: null };
  let head = 0;
  let drag = null;
  let bounds = [48, 72];

  function fitPitches() {
    let low = 127;
    let high = 0;
    for (const n of view.notes) {
      low = Math.min(low, n.midi);
      high = Math.max(high, n.midi);
    }
    bounds = view.notes.length ? [Math.max(0, low - 3), Math.min(127, high + 3)] : [48, 72];
  }

  const row = () => canvas.clientHeight / (bounds[1] - bounds[0] + 1);
  const xOf = (time) => KEYS + time * view.zoom - scroll.scrollLeft;
  const yOf = (midi) => (bounds[1] - midi) * row();
  const timeAt = (x) => Math.max(0, (x - KEYS + scroll.scrollLeft) / view.zoom);
  const midiAt = (y) => Math.max(0, Math.min(127, bounds[1] - Math.floor(y / row())));
  // Cómo queda una nota mientras se arrastra: todas las elegidas se mueven o estiran juntas.
  const shown = (n) => {
    const d = drag?.delta;
    if (!d || !view.selected.has(n.id)) return n;
    return { ...n, time: n.time + d.time, midi: n.midi + d.midi, duration: Math.max(0.03, n.duration + d.duration) };
  };

  function draw() {
    const width = scroll.clientWidth;
    const height = canvas.clientHeight;
    if (!width) return;
    const dpr = window.devicePixelRatio || 1;
    space.style.width = `${Math.max(width, KEYS + view.length * view.zoom)}px`;
    canvas.style.width = `${width}px`;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#120f20';
    g.fillRect(0, 0, width, height);
    const [low, high] = bounds;
    const h = row();

    for (let m = low; m <= high; m++) {
      if (BLACK.includes(m % 12)) {
        g.fillStyle = '#0c0a16';
        g.fillRect(KEYS, yOf(m), width, h);
      }
    }
    // Líneas de pulso según el tempo; más claras cada cuatro.
    const beat = view.bpm ? 60 / view.bpm : 1;
    const every = beat * view.zoom < 14 ? 4 : 1;
    for (let k = Math.max(0, Math.ceil((scroll.scrollLeft / view.zoom - view.phase) / beat)); xOf(view.phase + k * beat) < width; k++) {
      if (k % (every > 1 ? view.bar : 1)) continue;
      const x = xOf(view.phase + k * beat);
      g.fillStyle = k % view.bar ? '#241f38' : '#3b3458';
      if (x >= KEYS) g.fillRect(x, 0, 1, height);
    }
    if (view.loop) {
      g.fillStyle = 'rgba(251,191,36,.12)';
      const a = Math.max(KEYS, xOf(view.loop.from));
      g.fillRect(a, 0, Math.max(0, xOf(view.loop.to) - a), height);
    }
    for (const source of view.notes) {
      const n = shown(source);
      const left = xOf(n.time);
      const w = Math.max(3, n.duration * view.zoom - 1);
      if (left > width || left + w < KEYS) continue;
      const alpha = 0.45 + n.velocity * 0.55;
      g.globalAlpha = alpha;
      g.fillStyle = n.outside ? '#fb923c' : view.colors[n.track] || '#a78bfa';
      g.fillRect(left, yOf(n.midi), w, Math.max(2, h - 1));
      g.globalAlpha = 1;
      if (view.selected.has(source.id)) {
        g.strokeStyle = '#fff';
        g.lineWidth = 2;
        g.strokeRect(left - 1, yOf(n.midi) - 1, w + 2, Math.max(2, h - 1) + 2);
      }
    }
    if (xOf(head) >= KEYS) {
      g.fillStyle = '#fbbf24';
      g.fillRect(xOf(head), 0, 2, height);
    }

    g.font = '10px system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let m = low; m <= high; m++) {
      g.fillStyle = BLACK.includes(m % 12) ? '#2b2740' : '#e9e6f5';
      g.fillRect(0, yOf(m), KEYS, h - 0.5);
    }
    g.fillStyle = '#14101f';
    for (let m = low; m <= high; m++) if (m % 12 === 0) g.fillText(noteName(m), 4, yOf(m) + h / 2);
  }

  // La nota más cercana al toque, con margen para que sea cómodo con el dedo.
  function hit(x, y) {
    let best = null;
    for (const n of view.notes) {
      const left = xOf(n.time);
      const right = left + n.duration * view.zoom;
      const dx = Math.max(left - x, 0, x - right);
      const dy = Math.abs(yOf(n.midi) + row() / 2 - y);
      if (dx > 10 || dy > Math.max(row() / 2, 10)) continue;
      const distance = dx + dy;
      if (!best || distance < best.distance) best = { note: n, distance, edge: right - left > 2 * EDGE && right - x < EDGE };
    }
    return best;
  }

  const place = (e) => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (!view.editing || e.button) return;
    const [x, y] = place(e);
    const target = view.adding || x < KEYS ? null : hit(x, y);
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x, y, px: e.clientX, py: e.clientY, left: scroll.scrollLeft, note: target?.note, edge: target?.edge, moved: false };
    drag.additive = view.multi || e.shiftKey || e.ctrlKey || e.metaKey;
    drag.was = Boolean(target) && view.selected.has(target.note.id);
    if (target && !drag.was) onSelect(target.note.id, drag.additive);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.px;
    const dy = e.clientY - drag.py;
    if (!drag.moved && Math.hypot(dx, dy) < SLOP) return;
    drag.moved = true;
    if (!drag.note) {
      scroll.scrollLeft = drag.left - dx;
      window.scrollBy(0, (drag.lastY ?? drag.py) - e.clientY);
      drag.lastY = e.clientY;
      return;
    }
    if (drag.edge) drag.delta = { time: 0, midi: 0, duration: dx / view.zoom };
    else {
      // El grupo se frena cuando la primera nota llega a un borde, para no deformarlo.
      const group = view.notes.filter((n) => view.selected.has(n.id));
      const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
      const times = group.map((n) => n.time);
      const pitches = group.map((n) => n.midi);
      drag.delta = {
        time: clamp(dx / view.zoom, -Math.min(...times), view.length - 0.03 - Math.max(...times)),
        midi: clamp(-Math.round(dy / row()), bounds[0] - Math.min(...pitches), bounds[1] - Math.max(...pitches)),
        duration: 0,
      };
    }
    draw();
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { note, delta, moved, x, y, additive, was } = drag;
    drag = null;
    if (note && delta) onChange(delta);
    else if (note && !moved && was) onSelect(note.id, additive);
    else if (!moved && !note && x >= KEYS) {
      if (view.adding) onAdd(midiAt(y), timeAt(x));
      else if (!additive) onSelect(null);
    }
    draw();
  });
  canvas.addEventListener('pointercancel', () => {
    drag = null;
    draw();
  });
  canvas.addEventListener('click', (e) => {
    const [x] = place(e);
    if (!view.editing && x >= KEYS) onSeek(Math.min(view.length, timeAt(x)));
  });
  scroll.addEventListener('scroll', draw, { passive: true });
  new ResizeObserver(draw).observe(scroll);

  return {
    set(next) {
      view = { ...view, ...next };
      if (next.notes) fitPitches();
      canvas.classList.toggle('editing', view.editing);
      draw();
    },
    setHead(time, follow) {
      head = time;
      const px = time * view.zoom;
      const visible = scroll.clientWidth - KEYS;
      if (follow && (px < scroll.scrollLeft || px > scroll.scrollLeft + visible * 0.9)) {
        scroll.scrollLeft = Math.max(0, px - visible * 0.1);
      }
      draw();
    },
  };
}
