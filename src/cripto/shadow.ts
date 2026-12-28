/**
 * Libro sombra (2026-12-28): todo token al que el comité le dijo que no, o que el fusible bloqueó, queda anotado con la
 * entrada que habría tenido, su stop y su plan de salida. Después se completa cómo habría terminado. Es una cuenta
 * hipotética para juzgar al comité y al fusible: nunca abre ni cierra nada. Código puro.
 */
export interface ShadowPlan { entry: number; stop: number; take: number; hours: number }
export interface ShadowCandle { t: number; h: number; l: number; c: number }
export type ShadowExit = 'perdida' | 'ganancia' | 'tiempo';
export interface ShadowResult { exit: ShadowExit; pct: number; hoursIn: number }

const r1 = (n: number) => Math.round(n * 10) / 10;
export function planFor(entry: number, rules: { stopPct: number; takePct: number; hours: number }): ShadowPlan {
  return { entry, stop: entry * (1 - rules.stopPct / 100), take: entry * (1 + rules.takePct / 100), hours: rules.hours };
}
/**
 * Recorre las velas desde la entrada: lo primero que se toque manda. Si una misma vela toca el stop y la ganancia, cuenta
 * el stop (no se sabe cuál fue primero; se toma lo peor). Si se acaba el tiempo, sale al cierre de esa vela.
 * Sin velas dentro del plazo no hay resultado.
 */
export function simulate(plan: ShadowPlan, candles: ShadowCandle[], entryMs: number): ShadowResult | undefined {
  if (!(plan.entry > 0)) return undefined;
  const from = entryMs / 1000, until = from + plan.hours * 3600;
  const inside = candles.filter((c) => c.t >= from - 3600 && c.t <= until && [c.h, c.l, c.c].every((x) => Number.isFinite(x) && x > 0)).sort((a, b) => a.t - b.t);
  if (!inside.length) return undefined;
  for (const c of inside) {
    const hoursIn = r1(Math.max(0, (c.t - from) / 3600));
    if (c.l <= plan.stop) return { exit: 'perdida', pct: r1((plan.stop / plan.entry - 1) * 100), hoursIn };
    if (c.h >= plan.take) return { exit: 'ganancia', pct: r1((plan.take / plan.entry - 1) * 100), hoursIn };
  }
  const last = inside[inside.length - 1];
  return { exit: 'tiempo', pct: r1((last.c / plan.entry - 1) * 100), hoursIn: r1(Math.max(0, (last.t - from) / 3600)) };
}
/** Sin velas: solo el precio de ahora, recortado al stop y a la ganancia del plan. */
export function fromPrice(plan: ShadowPlan, price: number, hoursIn: number): ShadowResult | undefined {
  if (!(plan.entry > 0) || !(price > 0)) return undefined;
  if (price <= plan.stop) return { exit: 'perdida', pct: r1((plan.stop / plan.entry - 1) * 100), hoursIn: r1(hoursIn) };
  if (price >= plan.take) return { exit: 'ganancia', pct: r1((plan.take / plan.entry - 1) * 100), hoursIn: r1(hoursIn) };
  return { exit: 'tiempo', pct: r1((price / plan.entry - 1) * 100), hoursIn: r1(hoursIn) };
}

export interface ShadowRow { id: number; at: string; mint: string; name: string; why: string; detail: string; size_usd: number; status: string; exit_reason: string; exit_pct: number | null; pnl_usd: number | null }
export interface ContraRow { id: number; name: string; usd: number; status: string; pnl: number | null }
export interface ShadowLists {
  /** Dijo que no y habría ganado: lo que se dejó de ganar. */
  missed: ShadowRow[];
  /** Dijo que no y habría perdido: lo que se evitó. */
  saved: ShadowRow[];
  /** Posiciones que Javier abrió contra lo que dijo el comité. */
  contra: ContraRow[];
  pending: number; resolved: number; missedUsd: number; savedUsd: number; contraUsd: number;
}
export function shadowLists(rows: ShadowRow[], contra: ContraRow[], max = 12): ShadowLists {
  const done = rows.filter((r) => r.status === 'resuelto' && typeof r.pnl_usd === 'number');
  const missed = done.filter((r) => r.pnl_usd! > 0), saved = done.filter((r) => r.pnl_usd! <= 0);
  const sum = (l: { pnl_usd?: number | null; pnl?: number | null }[]) => Math.round(l.reduce((s, x) => s + Number(x.pnl_usd ?? x.pnl ?? 0), 0) * 100) / 100;
  return { missed: missed.slice(0, max), saved: saved.slice(0, max), contra: contra.slice(0, max), pending: rows.filter((r) => r.status === 'pendiente').length, resolved: done.length, missedUsd: sum(missed), savedUsd: sum(saved), contraUsd: sum(contra) };
}
