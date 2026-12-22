// Worker "kadmiel-midimagic": muestra la app en kadmiel.cl/MidiMagic trayéndola de Cloudflare Pages.
// Rutas: kadmiel.cl/MidiMagic*, kadmiel.cl/midimagic* y las mismas con www.
const ORIGIN = 'https://midimagic.pages.dev';
const PREFIX = '/MidiMagic';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const [, first, ...rest] = url.pathname.split('/');
    // Las rutas también capturan cosas como /MidiMagic-otro: se dejan pasar.
    if (first.toLowerCase() !== PREFIX.slice(1).toLowerCase()) return fetch(request);
    if (`/${first}` !== PREFIX || !rest.length) {
      url.pathname = `${PREFIX}/${rest.join('/')}`;
      return Response.redirect(url.href, 301);
    }
    return fetch(new Request(new URL(url.pathname + url.search, ORIGIN), request), { redirect: 'manual' });
  },
};
