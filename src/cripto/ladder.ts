/**
 * Escalera de talla (2026-12-28). Toda estrategia empieza en papel. «Real» solo se activa con la frase de Javier en la
 * página, y aun así minijavi NO firma ni ejecuta: anuncia el ticket para que Javier lo opere a mano, y mide el resultado
 * con la posición en papel gemela, abierta al tamaño del escalón.
 * Escalones: 25 % de la talla por 20 operaciones, 50 % por 20 más, luego 100 %. Subir: solo con «sube nivel» y solo si el
 * escalón ganó. Baja sola un escalón con 2 stops diarios en 7 días o con el saldo 25 % bajo su mejor punto. Código puro.
 */
export const LEVELS = [25, 50, 100] as const;
export type Level = (typeof LEVELS)[number];
export const OPS_PER_LEVEL = 20, DROP_DAILY_STOPS = 2, DROP_DRAWDOWN_PCT = 25;

export type LadderOrder = { kind: 'activar'; strategy: string; version: number } | { kind: 'subir'; strategy?: string; version?: number } | { kind: 'papel'; strategy?: string; version?: number };
const FILLERS = new Set(['javi', 'javier', 'minijavi', 'oye', 'por', 'favor', 'porfa', 'ya', 'ahora', 'la', 'el', 'de', 'del', 'estrategia', 'a', 'en', 'version']);
/** Solo la frase entera es la orden: «activa real base v2», «sube nivel», «vuelve a papel base v2». */
export function ladderOrder(text: string): LadderOrder | null {
  const w = String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_\-\s]/g, ' ').split(/\s+/).filter(Boolean).filter((x) => !FILLERS.has(x));
  if (!w.length || w.length > 6) return null;
  const tail = (from: number): { strategy?: string; version?: number } | null => {
    const rest = w.slice(from); if (!rest.length) return {};
    const joined = rest.join(' '), m = /^([a-z0-9_-]{1,40}) v ?(\d{1,4})$/.exec(joined) ?? /^([a-z0-9_-]{1,40}) (\d{1,4})$/.exec(joined);
    return m ? { strategy: m[1], version: Number(m[2]) } : null;
  };
  if ((w[0] === 'activa' || w[0] === 'activar') && w[1] === 'real') { const t = tail(2); return t && t.strategy && t.version ? { kind: 'activar', strategy: t.strategy, version: t.version } : null; }
  if ((w[0] === 'sube' || w[0] === 'subir') && w[1] === 'nivel') { const t = tail(2); return t ? { kind: 'subir', ...t } : null; }
  if ((w[0] === 'vuelve' || w[0] === 'volver') && w[1] === 'papel') { const t = tail(2); return t ? { kind: 'papel', ...t } : null; }
  if ((w[0] === 'desactiva' || w[0] === 'desactivar') && w[1] === 'real') { const t = tail(2); return t ? { kind: 'papel', ...t } : null; }
  return null;
}
/** Lo que aumenta el riesgo: activar real y subir de nivel. Solo en la página en modo dueño. */
export const raisesRisk = (o: LadderOrder) => o.kind === 'activar' || o.kind === 'subir';

export interface LadderState { mode: 'papel' | 'real'; level: Level | 0; levelSince: string; realSince: string; best: number }
export interface LadderOp { at_out: string; pnl: number }
const r2 = (n: number) => Math.round(n * 100) / 100;
export const nextLevel = (l: number): Level | null => (l === 25 ? 50 : l === 50 ? 100 : null);
export const prevLevel = (l: number): Level | null => (l === 100 ? 50 : l === 50 ? 25 : null);

/** ¿Puede subir? Solo si en ESTE escalón ya hay 20 operaciones cerradas y ganaron en total. */
export function canRaise(st: LadderState, ops: LadderOp[]): { ok: boolean; why: string; ops: number; net: number } {
  const mine = ops.filter((o) => o.at_out >= st.levelSince), net = r2(mine.reduce((s, o) => s + o.pnl, 0));
  if (st.mode !== 'real') return { ok: false, why: 'esa estrategia está en papel', ops: mine.length, net };
  if (!nextLevel(st.level)) return { ok: false, why: 'ya está en el 100 % de la talla', ops: mine.length, net };
  if (mine.length < OPS_PER_LEVEL) return { ok: false, why: `en el escalón del ${st.level} % van ${mine.length} de ${OPS_PER_LEVEL} operaciones cerradas`, ops: mine.length, net };
  if (!(net > 0)) return { ok: false, why: `el escalón del ${st.level} % no ganó (${net} USD en ${mine.length} operaciones)`, ops: mine.length, net };
  return { ok: true, why: '', ops: mine.length, net };
}
/** Días (en la zona del negocio) de los últimos 7 en que las pérdidas cerradas llegaron al stop diario. */
export function dailyStops(ops: LadderOp[], bank: number, stopPct: number, zone: string, now: Date, since = ''): number {
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  const from = new Date(now.getTime() - 7 * 86400_000).toISOString(), byDay = new Map<string, number>();
  for (const o of ops) if (o.at_out >= from && o.at_out >= since) byDay.set(day(o.at_out), (byDay.get(day(o.at_out)) ?? 0) + o.pnl);
  return [...byDay.values()].filter((v) => v <= -bank * stopPct / 100).length;
}
/** Saldo de la escalera: el banco más lo ganado o perdido desde que se activó real. */
export const balanceOf = (bank: number, ops: LadderOp[], realSince: string) => r2(bank + ops.filter((o) => o.at_out >= realSince).reduce((s, o) => s + o.pnl, 0));
/** ¿Debe bajar sola un escalón? Devuelve el motivo, o '' si no. */
export function dropReason(st: LadderState, ops: LadderOp[], bank: number, stopPct: number, zone: string, now: Date): string {
  if (st.mode !== 'real') return '';
  const stops = dailyStops(ops, bank, stopPct, zone, now, st.levelSince);
  if (stops >= DROP_DAILY_STOPS) return `${stops} stops diarios en 7 días`;
  const bal = balanceOf(bank, ops, st.realSince), best = Math.max(st.best || bank, bank);
  if (bal <= best * (1 - DROP_DRAWDOWN_PCT / 100)) return `el saldo (${bal} USD) quedó ${DROP_DRAWDOWN_PCT} % o más bajo su mejor punto (${r2(best)} USD)`;
  return '';
}
