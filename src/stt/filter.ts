/**
 * Filtro de lo que entrega la escucha, antes de que llegue a la pantalla o al modelo.
 * Con ruido (un telefono con parlante, la calle) el reconocimiento a veces devuelve texto en otro alfabeto o un par de
 * palabras de las que el mismo no esta seguro: eso no es la persona hablando.
 */

/** Hay letras que no son del alfabeto latino (cirilico, arabe, chino, coreano...). Numeros, signos y emojis no cuentan. */
export function foreignScript(text: string): boolean {
  for (const ch of text) if (/\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch)) return true;
  return false;
}

/**
 * Motivo para descartar un tramo reconocido, o '' si sirve.
 * - 'alfabeto': trae letras de otro alfabeto (se descarta siempre, tambien en los adelantos).
 * - 'confianza': tramo DEFINITIVO de pocas palabras con confianza por debajo de `min` (0 = no se mira). La confianza es
 *   `channel.alternatives[0].confidence` de Deepgram; su documentacion (leida el 2026-12-03) no da un rango ni un umbral
 *   recomendado: `min` sale de la medicion, no de la documentacion. Las frases largas no se descartan por esto.
 */
export function heardDrop(text: string, conf: number | undefined, isFinal: boolean, min: number, maxWords = 4): '' | 'alfabeto' | 'confianza' {
  if (!text) return '';
  if (foreignScript(text)) return 'alfabeto';
  if (isFinal && min > 0 && typeof conf === 'number' && conf < min && text.split(/\s+/).filter(Boolean).length <= maxWords) return 'confianza';
  return '';
}
