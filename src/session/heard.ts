/**
 * Interrupción (VOZ_INTERRUPCION, pedido por Javier el 2026-12-30): qué parte de una respuesta alcanzó a sonar antes del
 * corte, para que en el historial quede solo eso. Funciones puras: se prueban solas.
 */
/** Una frase de la respuesta con el tramo de audio (en segundos desde el inicio de la respuesta) en que suena. */
export interface Seg { text: string; from: number; to: number }

/** Voz del navegador: no hay tiempos reales; se estima a esta velocidad (la misma que usa la página para los subtítulos). */
export const CHARS_PER_SECOND = 14;

/** Lo que alcanzó a sonar hasta el segundo `t`: las frases completas y, de la que iba sonando, hasta la última palabra entera. */
export function heardText(segs: readonly Seg[], t: number): string {
  if (!(t > 0)) return '';
  const out: string[] = [];
  for (const s of segs) {
    if (!(s.to > s.from)) break;                 // su audio no llegó a salir
    if (t >= s.to - 0.05) { out.push(s.text); continue; }
    if (t <= s.from) break;
    const cut = Math.floor(s.text.length * ((t - s.from) / (s.to - s.from)));
    const part = s.text.slice(0, cut), sp = part.lastIndexOf(' ');
    const whole = cut >= s.text.length || s.text[cut] === ' ' ? part : sp > 0 ? part.slice(0, sp) : '';
    if (whole.trim()) out.push(whole.trim());
    break;
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Nota para el modelo en la frase siguiente de la persona: qué oyó y qué no de la respuesta que cortó. `more`: el corte
 * llegó cuando el modelo aún estaba respondiendo (había más por decir aunque todo lo enviado alcanzara a sonar).
 */
export function cutNote(heard: string, full: string, more = false): string {
  if (!full.trim() && !more) return '';
  if (heard.trim() === full.trim() && !more) return ''; // sonó todo lo que había: no hubo corte de verdad
  const tail = heard.trim().split(/\s+/).slice(-8).join(' ');
  return heard.trim()
    ? `\n\n(Nota del sistema: tu respuesta anterior quedó INTERRUMPIDA: la persona habló encima y solo alcanzó a oír hasta «…${tail}». Lo que seguía no sonó: no lo des por dicho. Atiende lo que dice ahora; si hace falta, retoma lo pendiente en una frase.)`
    : '\n\n(Nota del sistema: tu respuesta anterior quedó INTERRUMPIDA antes de sonar: la persona habló encima y no oyó nada de ella. No la des por dicha. Atiende lo que dice ahora.)';
}
