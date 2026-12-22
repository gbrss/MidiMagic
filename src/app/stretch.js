// Cambia la velocidad sin cambiar la altura (WSOLA): copia trozos cortos buscando dónde empalman mejor.
export function stretchAudio(input, rate, speed) {
  if (speed === 1) return input;
  const size = Math.round(rate * 0.05) & ~1;
  const hop = size / 2;
  const search = Math.round(rate * 0.012);
  const out = new Float32Array(Math.ceil(input.length / speed) + size);
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  let previous = 0;
  for (let k = 0; k * hop + size < out.length; k++) {
    const target = Math.round(k * hop * speed);
    let start = target;
    if (k) {
      // La continuación natural del trozo anterior; se busca algo parecido cerca del punto que toca.
      const natural = previous + hop;
      let best = -Infinity;
      for (let d = -search; d <= search; d += 4) {
        const from = target + d;
        if (from < 0 || from + hop >= input.length) continue;
        let sum = 0;
        for (let i = 0; i < hop; i += 6) sum += (input[from + i] || 0) * (input[natural + i] || 0);
        if (sum > best) [best, start] = [sum, from];
      }
    }
    for (let i = 0; i < size; i++) out[k * hop + i] += (input[start + i] || 0) * window[i];
    previous = start;
  }
  return out;
}
