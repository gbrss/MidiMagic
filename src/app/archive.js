// Música con licencia libre de Internet Archive, que deja buscar y descargar desde cualquier página.
const SITE = 'https://archive.org';
const PAGE = 20;
export const LONGEST = 1800;
// Colecciones que son sobre todo voz hablada.
const TALK = ['librivoxaudio', 'audio_bookspoetry', 'oldtimeradio', 'radioprograms', 'audio_podcast', 'podcasts', 'audio_news', 'audio_religion'];
// De mejor a peor para este uso: buena calidad sin bajar de más.
const FORMATS = ['VBR MP3', '320Kbps MP3', '256Kbps MP3', '192Kbps MP3', '160Kbps MP3', '128Kbps MP3', 'MP3', 'Ogg Vorbis', '64Kbps MP3', 'Flac', '24bit Flac', 'WAVE'];

export const LICENSES = {
  free: 'Uso libre',
  by: 'Nombra al autor',
  'by-sa': 'Nombra al autor y comparte igual',
  'by-nc': 'Nombra al autor, no comercial',
  'by-nc-sa': 'Nombra al autor, no comercial y comparte igual',
};

// Devuelve el texto de la licencia, o undefined si no deja hacer obras derivadas o no se reconoce.
export function licenseName(url = '') {
  if (/creativecommons\.org\/(publicdomain|licenses\/publicdomain)/.test(url)) return LICENSES.free;
  return LICENSES[url.match(/creativecommons\.org\/licenses\/([a-z-]+)/)?.[1]];
}

export function buildQuery(text) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!words.length) return null;
  const without = TALK.map((c) => ` AND NOT collection:${c}`).join('');
  return `${words.join(' AND ')} AND mediatype:audio AND licenseurl:*creativecommons* AND NOT licenseurl:*-nd*${without}`;
}

const first = (value) => (Array.isArray(value) ? value[0] : value) ?? '';
const all = (value) => [value ?? []].flat().join(', ');

async function json(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Internet Archive respondió ${response.status}`);
  return response.json();
}

export async function search(text, page, signal) {
  const query = buildQuery(text);
  if (!query) return { albums: [], more: false };
  const fields = ['identifier', 'title', 'creator', 'licenseurl'].map((f) => ['fl[]', f]);
  const params = new URLSearchParams([['q', query], ...fields, ['sort[]', 'downloads desc'], ['rows', PAGE], ['page', page], ['output', 'json']]);
  const { response } = await json(`${SITE}/advancedsearch.php?${params}`, signal);
  const albums = response.docs
    .map((d) => ({ id: d.identifier, title: first(d.title) || d.identifier, author: all(d.creator), license: licenseName(first(d.licenseurl)), page: `${SITE}/details/${d.identifier}` }))
    .filter((d) => d.license);
  return { albums, more: response.numFound > page * PAGE };
}

function seconds(length) {
  return String(length ?? '').split(':').reduce((total, part) => total * 60 + Number(part), 0) || 0;
}

// Cada tema suele estar en varios formatos: queda uno solo de cada uno.
export function pickTracks(files) {
  const best = new Map();
  for (const f of files) {
    const rank = FORMATS.indexOf(f.format);
    if (rank < 0 || f.private === 'true') continue;
    const key = (f.source === 'derivative' && typeof f.original === 'string' ? f.original : f.name).replace(/\.[^./]+$/, '');
    const other = best.get(key);
    // Los datos del tema pueden venir en cualquiera de sus formatos.
    const info = { title: other?.title || f.title, number: other?.number || parseInt(f.track, 10) || 0, length: other?.length || seconds(f.length) };
    const file = other && other.rank <= rank ? other : { rank, path: f.name, size: Number(f.size) || 0 };
    best.set(key, { ...file, ...info, key });
  }
  return [...best.values()]
    .sort((a, b) => a.number - b.number || a.key.localeCompare(b.key, undefined, { numeric: true }))
    .map(({ key, path, title, length, size }) => ({ path, title: title || key.split('/').pop().replace(/_/g, ' '), length, size }));
}

export async function listTracks(album, signal) {
  const { files = [] } = await json(`${SITE}/metadata/${encodeURIComponent(album.id)}`, signal);
  return pickTracks(files);
}

export async function download(album, track, onProgress, signal) {
  const path = track.path.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(`${SITE}/download/${encodeURIComponent(album.id)}/${path}`, { signal });
  if (!response.ok) throw new Error(`Internet Archive respondió ${response.status}`);
  const total = Number(response.headers.get('Content-Length')) || track.size;
  const reader = response.body.getReader();
  const chunks = [];
  for (let received = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total) onProgress(Math.min(1, received / total));
  }
  return new Blob(chunks, { type: 'audio/' + track.path.split('.').pop().toLowerCase() });
}
