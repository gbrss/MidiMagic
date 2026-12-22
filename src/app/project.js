// Guarda el último trabajo en este navegador (IndexedDB). Si no se puede, la app sigue funcionando sin guardar.
const open = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('midimagic', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('projects', mode);
      const request = action(transaction.objectStore('projects'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

const quiet = (job) => job.catch((error) => (console.warn('Guardado no disponible', error), undefined));

// El audio se guarda aparte: así cada cambio solo escribe los datos livianos.
export const saveAudio = (blob) => quiet(run('readwrite', (s) => s.put(blob, 'audio')));
export const saveState = (state) => quiet(run('readwrite', (s) => s.put(state, 'state')));
export const loadState = () => quiet(run('readonly', (s) => s.get('state')));
export const loadAudio = () => quiet(run('readonly', (s) => s.get('audio')));
export const clearProject = () => quiet(run('readwrite', (s) => s.clear()));
