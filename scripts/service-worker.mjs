// Al compilar, genera dist/sw.js con la lista de archivos que se guardan para usar la app sin internet.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';

// Sonidos, instrumentos y separador se guardan recién cuando se usan, para no gastar datos de más.
const LATER = ['yamnet/', 'separate/', 'sounds/', 'licenses/', 'og', '_headers'];

const source = (base, files, version, models) => `const BASE = '${base}';
const APP = 'midimagic-app-${version}';
const MODELS = 'midimagic-models-${models}';
const FILES = ${JSON.stringify(files)};
const isModel = (path) => /^(model|wasm|yamnet|separate|sounds)\\//.test(path.slice(BASE.length));

// Android entrega aquí lo que se comparte con la app. Queda en una caché aparte hasta que la página lo abre.
async function receive(request) {
  try {
    const files = (await request.formData()).getAll('archivos').filter((f) => typeof f !== 'string');
    await caches.delete('compartido');
    const cache = await caches.open('compartido');
    for (const [i, file] of files.entries()) {
      const headers = { 'Content-Type': file.type || 'application/octet-stream', 'X-Name': encodeURIComponent(file.name || 'audio') };
      await cache.put(BASE + 'compartido/' + i, new Response(file, { headers }));
    }
  } catch (error) {
    console.warn(error);
  }
  return Response.redirect(BASE + '?compartido', 303);
}

self.addEventListener('install', (event) => {
  const store = async (name, list) => {
    const cache = await caches.open(name);
    for (const path of list) if (!(await cache.match(path))) await cache.add(path);
  };
  event.waitUntil(
    Promise.all([store(APP, FILES.filter((f) => !isModel(f))), store(MODELS, FILES.filter(isModel))]).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('midimagic-') && n !== APP && n !== MODELS).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'POST' && url.pathname === BASE + 'compartir') {
    event.respondWith(receive(request));
    return;
  }
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  // La página se pide siempre a la red para recibir versiones nuevas; sin internet se usa la guardada.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.match(url.pathname)) || caches.match(BASE)));
    return;
  }
  const name = isModel(url.pathname) ? MODELS : APP;
  event.respondWith(
    caches.match(request).then(async (saved) => {
      if (saved) return saved;
      const response = await fetch(request);
      if (response.ok && response.status === 200 && (isModel(url.pathname) || url.pathname.startsWith(BASE + '_astro/'))) {
        const copy = response.clone();
        event.waitUntil(caches.open(name).then((cache) => cache.put(request, copy)).catch(() => {}));
      }
      return response;
    }),
  );
});
`;

async function digest(folder, files) {
  const hash = createHash('sha256');
  for (const f of files) hash.update(f).update(await readFile(new URL(f, folder)));
  return hash.digest('hex').slice(0, 12);
}

export default function serviceWorker() {
  let base;
  return {
    name: 'service-worker',
    hooks: {
      'astro:config:done': ({ config }) => {
        base = `${config.base.replace(/\/$/, '')}/`;
      },
      'astro:build:done': async ({ dir }) => {
        const entries = await readdir(dir, { recursive: true, withFileTypes: true });
        const root = decodeURIComponent(dir.pathname);
        const all = entries.filter((e) => e.isFile()).map((e) => `${e.parentPath}/${e.name}`.replace(/\/+/g, '/').slice(root.length)).sort();
        const files = all.filter((f) => !LATER.some((prefix) => f.startsWith(prefix)));
        const models = all.filter((f) => /^(model|wasm|yamnet|separate|sounds)\//.test(f));
        const urls = files.map((f) => `${base}${f.replace(/index\.html$/, '')}`);
        await writeFile(new URL('sw.js', dir), source(base, urls, await digest(dir, files), await digest(dir, models)));
      },
    },
  };
}
