// Forma de onda donde se elige el fragmento: arrastra los bordes, o arrastra en cualquier parte para marcar uno nuevo.
const GRAB = 18;

export function createWave(canvas, onChange) {
  const g = canvas.getContext('2d');
  let peaks = [];
  let duration = 0;
  let range = { from: 0, to: 0 };
  let buffer = null;
  let drag = null;

  function measure() {
    const width = canvas.clientWidth;
    if (!buffer || !width) return;
    canvas.width = width;
    const data = buffer.getChannelData(0);
    const step = data.length / width;
    peaks = Array.from({ length: width }, (_, x) => {
      let peak = 0;
      const end = Math.min(data.length, Math.floor((x + 1) * step));
      for (let i = Math.floor(x * step); i < end; i++) peak = Math.max(peak, Math.abs(data[i]));
      return peak;
    });
    draw();
  }

  function draw() {
    const { width, height } = canvas;
    g.clearRect(0, 0, width, height);
    const a = (range.from / duration) * width;
    const b = (range.to / duration) * width;
    g.fillStyle = 'rgba(167,139,250,.14)';
    g.fillRect(a, 0, b - a, height);
    peaks.forEach((peak, x) => {
      const h = Math.max(1, peak * height);
      g.fillStyle = x >= a && x <= b ? '#a78bfa' : '#453d66';
      g.fillRect(x, (height - h) / 2, 1, h);
    });
    g.fillStyle = '#fff';
    for (const x of [Math.min(width - 4, a), Math.max(0, b - 4)]) {
      g.fillRect(x, 0, 4, height);
    }
  }

  const xOf = (e) => e.clientX - canvas.getBoundingClientRect().left;
  const timeOf = (x) => Math.max(0, Math.min(duration, (x / canvas.clientWidth) * duration));

  canvas.addEventListener('pointerdown', (e) => {
    if (!duration) return;
    const x = xOf(e);
    const a = (range.from / duration) * canvas.clientWidth;
    const b = (range.to / duration) * canvas.clientWidth;
    const edge = Math.abs(x - a) < Math.abs(x - b) ? 'from' : 'to';
    const near = Math.min(Math.abs(x - a), Math.abs(x - b)) < GRAB;
    drag = { x, anchor: near ? range[edge === 'from' ? 'to' : 'from'] : timeOf(x), near };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const x = xOf(e);
    if (!drag.moved && Math.abs(x - drag.x) < 5) return;
    drag.moved = true;
    const time = timeOf(x);
    range = { from: Math.min(time, drag.anchor), to: Math.max(time, drag.anchor) };
    draw();
    onChange(range);
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => (drag = null));
  new ResizeObserver(measure).observe(canvas);

  return {
    load(next) {
      buffer = next;
      duration = next.duration;
      measure();
    },
    setRange(next) {
      range = next;
      if (duration) draw();
    },
  };
}
