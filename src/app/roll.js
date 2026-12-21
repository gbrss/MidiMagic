const KEYS = 40;
const BLACK = [1, 3, 6, 8, 10];
const NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
export const noteName = (midi) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

export function createRoll(scroll, space, canvas, onSeek) {
  const g = canvas.getContext('2d');
  let notes = [];
  let length = 1;
  let zoom = 90;
  let head = 0;

  function draw() {
    const width = scroll.clientWidth;
    const height = canvas.clientHeight;
    if (!width) return;
    const dpr = window.devicePixelRatio || 1;
    space.style.width = `${Math.max(width, KEYS + length * zoom)}px`;
    canvas.style.width = `${width}px`;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#120f20';
    g.fillRect(0, 0, width, height);

    let low = 127;
    let high = 0;
    for (const n of notes) {
      low = Math.min(low, n.midi);
      high = Math.max(high, n.midi);
    }
    if (!notes.length) [low, high] = [48, 72];
    low -= 2;
    high += 2;
    const row = height / (high - low + 1);
    const y = (midi) => (high - midi) * row;
    const x = (time) => KEYS + time * zoom - scroll.scrollLeft;

    for (let m = low; m <= high; m++) {
      if (BLACK.includes(m % 12)) {
        g.fillStyle = '#0c0a16';
        g.fillRect(KEYS, y(m), width, row);
      }
    }
    g.fillStyle = '#2a2540';
    for (let s = Math.floor(scroll.scrollLeft / zoom); x(s) < width; s++) {
      if (x(s) >= KEYS) g.fillRect(x(s), 0, 1, height);
    }
    for (const n of notes) {
      const left = x(n.time);
      const w = Math.max(2, n.duration * zoom - 1);
      if (left > width || left + w < KEYS) continue;
      g.fillStyle = `rgba(167,139,250,${0.45 + n.velocity * 0.55})`;
      g.fillRect(left, y(n.midi), w, Math.max(2, row - 1));
    }
    if (x(head) >= KEYS) {
      g.fillStyle = '#fbbf24';
      g.fillRect(x(head), 0, 2, height);
    }

    g.font = '10px system-ui, sans-serif';
    g.textBaseline = 'middle';
    for (let m = low; m <= high; m++) {
      g.fillStyle = BLACK.includes(m % 12) ? '#2b2740' : '#e9e6f5';
      g.fillRect(0, y(m), KEYS, row - 0.5);
      if (m % 12 === 0) {
        g.fillStyle = '#14101f';
        g.fillText(noteName(m), 4, y(m) + row / 2);
      }
    }
  }

  scroll.addEventListener('scroll', draw, { passive: true });
  new ResizeObserver(draw).observe(scroll);
  canvas.addEventListener('click', (e) => {
    const px = e.clientX - canvas.getBoundingClientRect().left;
    if (px >= KEYS) onSeek(Math.min(length, (px - KEYS + scroll.scrollLeft) / zoom));
  });

  return {
    set(next) {
      ({ notes = notes, length = length, zoom = zoom } = next);
      draw();
    },
    setHead(time, follow) {
      head = time;
      const px = time * zoom;
      const view = scroll.clientWidth - KEYS;
      if (follow && (px < scroll.scrollLeft || px > scroll.scrollLeft + view * 0.9)) {
        scroll.scrollLeft = Math.max(0, px - view * 0.1);
      }
      draw();
    },
  };
}
