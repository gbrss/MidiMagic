// Ventana para buscar música libre y cargar un tema.
import { LONGEST, download, listTracks, search } from './archive.js';
import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;

export function createLibrary(onPick) {
  const dialog = $('library');
  let text = '';
  let page = 1;
  let current;

  const say = (message) => ($('libraryStatus').textContent = message);

  // Cada pedido cancela el anterior, y cerrar la ventana cancela el que esté en curso.
  async function run(message, job) {
    current?.abort();
    const mine = (current = new AbortController());
    say(message);
    try {
      await job(mine.signal);
      if (!mine.signal.aborted && $('libraryStatus').textContent === message) say('');
    } catch (error) {
      if (mine.signal.aborted) return;
      console.warn(error);
      say(t('No pude conectar con Internet Archive. Revisa tu conexión y prueba de nuevo.'));
    } finally {
      if (current === mine) $('libraryProgress').hidden = true;
    }
  }

  function row(title, detail, onClick) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const name = document.createElement('strong');
    const small = document.createElement('span');
    button.type = 'button';
    name.textContent = title;
    small.textContent = detail;
    button.append(name, small);
    if (onClick) button.addEventListener('click', onClick);
    else button.disabled = true;
    item.append(button);
    return item;
  }

  function showAlbums(visible) {
    $('albums').hidden = !visible;
    $('album').hidden = visible;
  }

  const find = () =>
    run(t('Buscando…'), async (signal) => {
      const { albums, more } = await search(text, page, signal);
      if (signal.aborted) return;
      $('albumList').append(...albums.map((a) => row(a.title, [a.author, t(a.license)].filter(Boolean).join(' · '), () => open(a))));
      $('libraryMore').hidden = !more;
      if (!$('albumList').children.length) say(t('No encontré nada. Prueba con menos palabras o en inglés.'));
    });

  function open(album) {
    showAlbums(false);
    $('albumTitle').textContent = album.title;
    $('albumInfo').textContent = [album.author, t(album.license)].filter(Boolean).join(' · ');
    $('albumPage').href = album.page;
    $('trackList').replaceChildren();
    dialog.scrollTop = 0;
    run(t('Cargando los temas…'), async (signal) => {
      const tracks = await listTracks(album, signal);
      if (signal.aborted) return;
      $('trackList').append(
        ...tracks.map((track) => {
          const long = track.length > LONGEST;
          const detail = [track.length ? clock(track.length) : '', long ? t('demasiado largo') : ''].filter(Boolean).join(' · ');
          return row(track.title, detail, long ? null : () => pick(album, track));
        }),
      );
      if (!tracks.length) say(t('Aquí no hay temas que se puedan cargar.'));
    });
  }

  const pick = (album, track) =>
    run(t('Descargando «{name}»…', { name: track.title }), async (signal) => {
      $('libraryProgress').value = 0;
      $('libraryProgress').hidden = false;
      const blob = await download(album, track, (value) => ($('libraryProgress').value = value), signal);
      if (signal.aborted) return;
      dialog.close();
      onPick(blob, `${track.title.replace(/[\\/:*?"<>|]/g, ' ')}.${track.path.split('.').pop()}`, { author: album.author, license: album.license, page: album.page });
    });

  $('libraryForm').addEventListener('submit', (e) => {
    e.preventDefault();
    text = $('libraryText').value;
    page = 1;
    $('albumList').replaceChildren();
    $('libraryMore').hidden = true;
    showAlbums(true);
    $('libraryText').blur();
    find();
  });
  $('libraryMore').addEventListener('click', () => {
    page++;
    find();
  });
  $('albumBack').addEventListener('click', () => {
    current?.abort();
    $('libraryProgress').hidden = true;
    say('');
    showAlbums(true);
  });
  $('libraryClose').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    current?.abort();
    $('libraryProgress').hidden = true;
    say('');
  });

  return { open: () => dialog.showModal() };
}
