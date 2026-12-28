/**
 * Modo cripto, fase 5: qué pasó después y cuánto acertó cada uno, y las posiciones EN PAPEL.
 * Nada de esto mueve dinero: las posiciones son anotaciones con el precio público de GeckoTerminal. Nunca se firma ni se
 * envía una transacción, y no hay billetera.
 *
 * Cuándo cuenta como rug (decisión mía, sin dato de Javier; cambiar aquí): a las 24 h o a los 7 días el precio o la
 * liquidez cayeron 80 % o más frente al momento del análisis, o el pool ya no existe en GeckoTerminal.
 */
export const RUG_DROP = 0.8;
export const MIN_RANKING = 20;

export interface OutcomeRow { price_usd: number | null; liquidity_usd: number | null; price_24h: number | null; liquidity_24h: number | null; at_24h: string; price_7d: number | null; liquidity_7d: number | null; at_7d: string }
export type Outcome = { known: false } | { known: true; rug: boolean; when: '24h' | '7d'; priceChange?: number; liqChange?: number; gone: boolean };

const drop = (before: number | null, after: number | null) => (before && before > 0 && after !== null && after !== undefined ? (after - before) / before : undefined);

/** Resultado de un análisis: el de 7 días si ya existe, si no el de 24 h; sin ninguno, desconocido. Un rug a las 24 h cuenta aunque luego rebote. */
export function outcome(r: OutcomeRow): Outcome {
  const at = (p: number | null, l: number | null, when: '24h' | '7d') => {
    const gone = (p === null || p === undefined) && (l === null || l === undefined);
    const pc = drop(r.price_usd, p), lc = drop(r.liquidity_usd, l);
    return { known: true as const, when, gone, priceChange: pc, liqChange: lc, rug: gone || (pc !== undefined && pc <= -RUG_DROP) || (lc !== undefined && lc <= -RUG_DROP) };
  };
  const o24 = r.at_24h ? at(r.price_24h, r.liquidity_24h, '24h') : undefined, o7 = r.at_7d ? at(r.price_7d, r.liquidity_7d, '7d') : undefined;
  if (o24?.rug) return o24;
  return o7 ?? o24 ?? { known: false };
}

/** Acierto de un voto: rojo acierta si hubo rug, verde si no lo hubo. Amarillo no se cuenta (es "cuidado"). */
export function grade(light: string, rug: boolean): 'acierto' | 'falso_verde' | 'falsa_alarma' | 'amarillo' {
  if (light === 'amarillo') return 'amarillo';
  if (light === 'rojo') return rug ? 'acierto' : 'falsa_alarma';
  return rug ? 'falso_verde' : 'acierto';
}

export interface RankRow { who: string; evaluated: number; hits: number; falseGreen: number; falseAlarm: number; yellow: number; rate: number | null;
  /** Calibración (Brier): promedio de (confianza − resultado)², con resultado 1 si acertó y 0 si no. Más bajo es mejor. Sin confianza guardada, no hay. */
  brier: number | null; brierN: number }
/** Ranking de los miembros, de Jev y de la decisión del comité sobre los análisis con resultado conocido. */
export function ranking(rows: (OutcomeRow & { light: string; jev_light: string; jev_conf?: number | null; ballots: string })[]): { rows: RankRow[]; evaluated: number; pending: number; enough: boolean } {
  const acc = new Map<string, RankRow>(), sq = new Map<string, number>();
  const add = (who: string, light: string, rug: boolean, conf?: number | null) => {
    const r = acc.get(who) ?? { who, evaluated: 0, hits: 0, falseGreen: 0, falseAlarm: 0, yellow: 0, rate: null, brier: null, brierN: 0 };
    const g = grade(light, rug); r.evaluated++;
    if (g !== 'amarillo' && typeof conf === 'number' && Number.isFinite(conf) && conf >= 0 && conf <= 1) { r.brierN++; sq.set(who, (sq.get(who) ?? 0) + (conf - (g === 'acierto' ? 1 : 0)) ** 2); }
    if (g === 'acierto') r.hits++; else if (g === 'falso_verde') r.falseGreen++; else if (g === 'falsa_alarma') r.falseAlarm++; else r.yellow++;
    acc.set(who, r);
  };
  let evaluated = 0, pending = 0;
  for (const row of rows) {
    const o = outcome(row); if (!o.known) { pending++; continue; }
    evaluated++;
    add('Decisión del comité', row.light, o.rug);
    if (row.jev_light) add('Jev', row.jev_light, o.rug, row.jev_conf);
    let ballots: { label?: string; vote?: { light: string; confidence?: number } }[] = []; try { ballots = JSON.parse(row.ballots || '[]'); } catch { /* fila rara */ }
    for (const b of ballots) if (b.vote && b.label) add(String(b.label).replace(/\s*\(.*\)$/, ''), b.vote.light, o.rug, b.vote.confidence);
  }
  const out = [...acc.values()].map((r) => { const counted = r.evaluated - r.yellow; return { ...r, rate: counted ? Math.round((r.hits / counted) * 1000) / 10 : null, brier: r.brierN ? Math.round(((sq.get(r.who) ?? 0) / r.brierN) * 1000) / 1000 : null }; })
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || a.falseGreen - b.falseGreen || b.evaluated - a.evaluated);
  return { rows: out, evaluated, pending, enough: evaluated >= MIN_RANKING };
}

/** Ganancia o pérdida en papel de una posición abierta o cerrada (precio de entrada y de salida o actual). */
export function paperPnl(usd: number, priceIn: number | null, priceNow: number | null): { value: number; pnl: number; pct: number } | null {
  if (!priceIn || priceIn <= 0 || priceNow === null || priceNow === undefined || !Number.isFinite(priceNow)) return null;
  const value = usd * (priceNow / priceIn);
  return { value: Math.round(value * 100) / 100, pnl: Math.round((value - usd) * 100) / 100, pct: Math.round(((priceNow - priceIn) / priceIn) * 1000) / 10 };
}
