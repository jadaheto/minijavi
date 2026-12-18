/**
 * Decisión del modo cripto (fase 3), EN CÓDIGO. Orden fijo, aprobado por Javier:
 *  1. Piso de seguridad: si algún miembro votó rojo con confianza ≥ 0,7, el resultado es rojo. Nada lo baja.
 *  2. Jev (solo con JEV_API_KEY, y solo si respondió él mismo, fuera de modo sombra y con confianza ≥ 0,6).
 *  3. Mayoría simple: un color con al menos 2 votos de los 3 miembros.
 *  4. Sin mayoría (votos repartidos o muchas abstenciones): rojo y queda para que Javier lo revise.
 * Es una señal de riesgo de rug, nunca una recomendación de compra.
 */
import type { Ballot, Light } from './committee';

export type DecidedBy = 'piso' | 'jev' | 'mayoria' | 'sin_mayoria';
export interface Verdict { light: Light; by: DecidedBy; review: boolean; reason: string; jev?: { light: string; confidence: number | null; used: boolean } }

export const FLOOR = 0.7;
export const JEV_MIN = 0.6;

/** El piso y la mayoría no necesitan a nadie más; Jev solo se pregunta si el piso no decidió. */
export function floorHit(ballots: Ballot[]): Ballot | undefined {
  return ballots.find((b) => b.vote?.light === 'rojo' && b.vote.confidence >= FLOOR);
}

export function decideLight(ballots: Ballot[], jev?: { light: string; confidence: number | null; usable: boolean }): Verdict {
  const hit = floorHit(ballots);
  const jevInfo = jev ? { light: jev.light, confidence: jev.confidence, used: false } : undefined;
  if (hit) return { light: 'rojo', by: 'piso', review: false, reason: `${hit.label} votó rojo con confianza ${hit.vote!.confidence} (piso de seguridad: ${FLOOR})`, jev: jevInfo };
  if (jev?.usable && (jev.light === 'verde' || jev.light === 'amarillo' || jev.light === 'rojo') && (jev.confidence ?? 0) >= JEV_MIN)
    return { light: jev.light, by: 'jev', review: false, reason: `Jev eligió ${jev.light} con confianza ${Math.round((jev.confidence ?? 0) * 100) / 100}`, jev: { ...jevInfo!, used: true } };
  const count: Record<Light, number> = { verde: 0, amarillo: 0, rojo: 0 };
  for (const b of ballots) if (b.vote) count[b.vote.light]++;
  const top = (Object.keys(count) as Light[]).find((l) => count[l] >= 2);
  if (top) return { light: top, by: 'mayoria', review: false, reason: `mayoría: ${count[top]} votos ${top}`, jev: jevInfo };
  const cast = ballots.filter((b) => b.vote).length;
  return { light: 'rojo', by: 'sin_mayoria', review: true, reason: cast < 2 ? `solo ${cast} voto${cast === 1 ? '' : 's'} válido${cast === 1 ? '' : 's'}: no alcanza para decidir` : 'votos repartidos sin mayoría', jev: jevInfo };
}

export const BY_TEXT: Record<DecidedBy, string> = { piso: 'piso de seguridad', jev: 'Jev', mayoria: 'mayoría del comité', sin_mayoria: 'sin mayoría: queda en rojo hasta que lo revises' };
