// La app se publica en una subcarpeta (kadmiel.cl/MidiMagic). Convierte '/x' en la ruta real de ese archivo.
export const at = (path) => import.meta.env.BASE_URL.replace(/\/$/, '') + path;
