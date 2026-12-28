/**
 * Palabras de parada del modo cripto (2026-12-28). Primero se actúa, luego se habla: la frase la reconoce el CÓDIGO, antes
 * de que la vea ningún modelo. Solo cuenta si la frase entera es la orden (con muletillas o el nombre del avatar).
 *  - «pausa cripto»: no hay posiciones nuevas; las salidas siguen.   - «sigue cripto»: quita la pausa (AUMENTA riesgo).
 *  - «cierra todo»: cierra cada posición abierta y deja la pausa.     - «kill»: deja el archivo KILL y hace «cierra todo».
 * Lo que aumenta riesgo solo vale en la página en modo dueño, nunca por Telegram ni WhatsApp.
 */
export type StopWord = 'pausa' | 'sigue' | 'cierra' | 'kill';
const FILLERS = new Set(['javi', 'javier', 'minijavi', 'oye', 'por', 'favor', 'porfa', 'ya', 'ahora', 'mismo', 'el', 'la', 'lo', 'las', 'los', 'de', 'del', 'en', 'modo', 'ok', 'listo']);
const ORDERS: Record<string, StopWord> = {
  pausacripto: 'pausa', pausarcripto: 'pausa', criptopausa: 'pausa', pausacriptomonedas: 'pausa', pausacrypto: 'pausa', pausakripto: 'pausa',
  siguecripto: 'sigue', seguircripto: 'sigue', reanudacripto: 'sigue', reanudarcripto: 'sigue', continuacripto: 'sigue', criptosigue: 'sigue', siguecrypto: 'sigue', siguekripto: 'sigue',
  cierratodo: 'cierra', cierratodocripto: 'cierra', cierratodas: 'cierra', cierratodasposiciones: 'cierra', cerrartodo: 'cierra', cierratodocrypto: 'cierra',
  kill: 'kill', killcripto: 'kill', criptokill: 'kill', kil: 'kill', quil: 'kill', killcrypto: 'kill',
};
/** Las que aumentan el riesgo: solo en el chat local (la página en modo dueño). */
export const RAISES_RISK: ReadonlySet<StopWord> = new Set<StopWord>(['sigue']);
export function stopWord(text: string): StopWord | null {
  const w = String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (!w.length || w.length > 8) return null;
  return ORDERS[w.filter((x) => !FILLERS.has(x)).join('')] ?? null;
}
