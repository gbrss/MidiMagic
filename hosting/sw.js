// La app vivía antes en la raíz de midimagic.pages.dev. Esto retira aquella versión guardada y libera su espacio.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => /^(app|models)-/.test(n)).map((n) => caches.delete(n))))
      .then(() => self.registration.unregister()),
  );
});
