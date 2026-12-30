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
  /** Resumen por color: «si se hubiera entrado con amarillo (o rojo, o lo que frenó el fusible), ¿cómo habría salido?». */
  colors: ColorStat[];
}
/** Lo que habría pasado con todo lo de un color, con el mismo plan del papel. Cuenta hipotética: velas, sin costos de entrar y salir. */
export interface ColorStat { key: 'amarillo' | 'rojo' | 'fusible'; label: string; resolved: number; pending: number; won: number; lost: number; netUsd: number; avgUsd: number | null; avgPct: number | null; stops: number; takes: number; timeouts: number }
const COLORS: [ColorStat['key'], string][] = [['amarillo', 'Amarillo del comité'], ['rojo', 'Rojo del comité'], ['fusible', 'Verde que frenó el fusible']];
export function colorStats(rows: ShadowRow[]): ColorStat[] {
  const r2 = (n: number) => Math.round(n * 100) / 100, out: ColorStat[] = [];
  for (const [key, label] of COLORS) {
    const mine = rows.filter((r) => (key === 'fusible' ? r.why === 'fusible' : r.why === 'comite' && r.detail === key));
    const done = mine.filter((r) => r.status === 'resuelto' && typeof r.pnl_usd === 'number');
    if (!mine.length) continue;
    const net = done.reduce((s, x) => s + Number(x.pnl_usd), 0), pcts = done.filter((x) => typeof x.exit_pct === 'number');
    out.push({ key, label, resolved: done.length, pending: mine.filter((r) => r.status === 'pendiente').length, won: done.filter((x) => x.pnl_usd! > 0).length, lost: done.filter((x) => x.pnl_usd! <= 0).length,
      netUsd: r2(net), avgUsd: done.length ? r2(net / done.length) : null, avgPct: pcts.length ? r2(pcts.reduce((s, x) => s + Number(x.exit_pct), 0) / pcts.length) : null,
      stops: done.filter((x) => x.exit_reason === 'perdida').length, takes: done.filter((x) => x.exit_reason === 'ganancia').length, timeouts: done.filter((x) => x.exit_reason === 'tiempo').length });
  }
  return out;
}
/** Una línea por color, para decirla o mostrarla. Con menos de 30 resueltos avisa que es pronto. */
export function colorLine(c: ColorStat, need = 30): string {
  if (!c.resolved) return `${c.label}: ${c.pending} esperando su plazo, ninguno con resultado todavía.`;
  return `${c.label}: ${c.resolved} con resultado (${c.won} habrían ganado, ${c.lost} habrían perdido), neto ${c.netUsd} USD, promedio ${c.avgUsd} USD por operación${c.avgPct === null ? '' : ` (${c.avgPct} %)`}; salidas: ${c.takes} por ganancia, ${c.stops} por stop, ${c.timeouts} por tiempo${c.pending ? `; ${c.pending} esperando` : ''}.${c.resolved < need ? ` Son pocos (menos de ${need}): todavía no dice mucho.` : ''}`;
}
export function shadowLists(rows: ShadowRow[], contra: ContraRow[], max = 12): ShadowLists {
  const done = rows.filter((r) => r.status === 'resuelto' && typeof r.pnl_usd === 'number');
  const missed = done.filter((r) => r.pnl_usd! > 0), saved = done.filter((r) => r.pnl_usd! <= 0);
  const sum = (l: { pnl_usd?: number | null; pnl?: number | null }[]) => Math.round(l.reduce((s, x) => s + Number(x.pnl_usd ?? x.pnl ?? 0), 0) * 100) / 100;
  return { missed: missed.slice(0, max), saved: saved.slice(0, max), contra: contra.slice(0, max), pending: rows.filter((r) => r.status === 'pendiente').length, resolved: done.length, missedUsd: sum(missed), savedUsd: sum(saved), contraUsd: sum(contra), colors: colorStats(rows) };
}
