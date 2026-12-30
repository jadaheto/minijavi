/**
 * Arranque anticipado (VOZ_ANTICIPADO, pedido por Javier el 2026-12-30): ¿la frase definitiva pide lo mismo que la que se
 * usó para adelantar el trabajo? Regla simple y sin modelo; lo que no resuelve lo decide Jev (si está activo) o se
 * descarta. Funciones puras: se prueban solas.
 */
const plain = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9ñ]+/).filter(Boolean);

/** Palabras que no cambian lo que se pide: saludos al asistente, cortesías y muletillas. */
const FILLERS = new Set(['javi', 'javier', 'oye', 'ey', 'hey', 'eh', 'em', 'mmm', 'pues', 'bueno', 'este', 'mira', 'por', 'favor', 'porfa', 'porfavor', 'gracias', 'ok', 'okey', 'listo', 'dale']);

export type Same = 'igual' | 'duda' | 'distinto';

/**
 * `igual`: mismas palabras, o solo cambian muletillas y cortesías. `duda`: casi las mismas palabras (una corrección de la
 * transcripción, un plural): lo decide Jev o se descarta. `distinto`: la frase siguió o cambió; el trabajo adelantado no sirve.
 */
export function sameIntent(ahead: string, final: string): Same {
  const a = plain(ahead), b = plain(final);
  if (!a.length || !b.length) return 'distinto';
  if (a.join(' ') === b.join(' ')) return 'igual';
  const ca = a.filter((w) => !FILLERS.has(w)), cb = b.filter((w) => !FILLERS.has(w));
  if (!ca.length || !cb.length) return 'distinto';
  if (ca.join(' ') === cb.join(' ')) return 'igual';
  // Mismo número de palabras con sentido y como mucho una distinta (y parecida): la transcripción se corrigió.
  if (ca.length !== cb.length || ca.length < 3) return 'distinto';
  const diff = ca.map((w, i) => [w, cb[i]]).filter(([x, y]) => x !== y);
  if (diff.length === 1 && close(diff[0][0], diff[0][1])) return 'duda';
  return 'distinto';
}
/** Dos palabras que pueden ser la misma mal oída: comparten el comienzo y difieren poco en largo ("hora"/"horas", "esta"/"estan"). */
function close(x: string, y: string): boolean {
  if (/^\d+$/.test(x) || /^\d+$/.test(y)) return false; // un número distinto es otra pregunta
  const n = Math.min(x.length, y.length);
  let same = 0; while (same < n && x[same] === y[same]) same++;
  return n >= 3 && same >= Math.max(3, n - 1) && Math.abs(x.length - y.length) <= 2;
}
