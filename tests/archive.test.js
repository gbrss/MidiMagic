import { expect, test } from 'vitest';
import { buildQuery, licenseName, pickTracks } from '../src/app/archive.js';

test('reconoce las licencias que dejan transformar la obra', () => {
  const cc = 'http://creativecommons.org';
  expect(licenseName(`${cc}/publicdomain/zero/1.0/`)).toBe('Uso libre');
  expect(licenseName(`${cc}/licenses/publicdomain/`)).toBe('Uso libre');
  expect(licenseName(`${cc}/licenses/by-nc/3.0/`)).toBe('Nombra al autor, no comercial');
  for (const other of [`${cc}/licenses/by-nd/4.0/`, `${cc}/licenses/by-nc-nd/3.0/`, `${cc}/licenses/sampling+/1.0/`, undefined]) expect(licenseName(other)).toBeUndefined();
});

test('la búsqueda ignora símbolos que cambiarían la consulta', () => {
  expect(buildQuery('Chopin: "Étude" (op. 10) OR *')).toMatch(/^chopin AND étude AND op AND 10 AND or AND mediatype:audio/);
  expect(buildQuery(' *:() ')).toBeNull();
});

test('deja un archivo por tema, ordenados', () => {
  const tracks = pickTracks([
    { name: 'b/02 dos.flac', format: 'Flac', source: 'original', title: 'Dos', track: '2/9', length: '60.4', size: '900' },
    { name: 'b/02 dos.mp3', format: 'VBR MP3', source: 'derivative', original: 'b/02 dos.flac', length: '01:00', size: '90' },
    { name: '01_uno.mp3', format: 'VBR MP3', source: 'original', track: '1', length: '1:02:03' },
    { name: '01_uno_64kb.mp3', format: '64Kbps MP3', source: 'derivative', original: '01_uno.mp3' },
    { name: 'tapa.jpg', format: 'JPEG', source: 'original' },
    { name: 'oculto.mp3', format: 'VBR MP3', source: 'original', private: 'true' },
  ]);
  expect(tracks).toEqual([
    { path: '01_uno.mp3', title: '01 uno', length: 3723, size: 0 },
    { path: 'b/02 dos.mp3', title: 'Dos', length: 60.4, size: 90 },
  ]);
});
