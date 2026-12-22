// Los textos se escriben en español y esa frase es la clave de su traducción.
import en from './en.js';

export const lang = typeof document === 'undefined' ? 'es' : document.documentElement.lang || 'es';

export function translate(text, values = {}, to = lang) {
  const found = to === 'en' ? (en[text] ?? text) : text;
  return found.replace(/\{(\w+)\}/g, (_, key) => values[key]);
}

export const t = (text, values) => translate(text, values);
