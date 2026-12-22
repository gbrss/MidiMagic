// Nombre y color de cada pista, y los ajustes que le convienen por defecto.
export const TRACKS = {
  main: { name: 'Pista', color: '#a78bfa' },
  other: { name: 'Acompañamiento', color: '#a78bfa' },
  vocals: { name: 'Voz', color: '#f472b6' },
  bass: { name: 'Bajo', color: '#34d399' },
  drums: { name: 'Batería', color: '#fcd34d' },
};

// La voz y el bajo cantan de a una nota: si no se eligió un límite, se usa ese.
export function inheritVoices(id, settings) {
  if (id !== 'vocals' && id !== 'bass') return settings;
  return { ...settings, voices: settings.voices || 1, join: Math.max(settings.join, id === 'vocals' ? 80 : 30) };
}
