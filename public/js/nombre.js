// El nombre del avatar dentro de una frase reconocida por el propio equipo (navegador o app de Mac).
const NAMES = new Set(['javi', 'jabi', 'javy', 'yavi', 'xavi', 'havi', 'javier', 'jabier', 'xavier']);
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Lo que viene después del nombre, o null si la frase no lo trae. */
export const orden = (frase) => {
  const w = String(frase ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean), i = w.findIndex((x) => NAMES.has(fold(x)));
  return i < 0 ? null : w.slice(i + 1).join(' ');
};
