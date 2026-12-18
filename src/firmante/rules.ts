/**
 * Reglas del firmante (X3b). Funciones puras sobre el estado guardado en su volumen: qué compra se permite, cómo se anota
 * una venta y cuándo se bloquea. Las aplica el firmante aunque quien le pida algo (el avatar) se equivoque o lo engañen.
 * Valores aprobados por Javier el 2026-12-18: 10 USD por operación, pérdida máxima 20 USD al día y 50 USD en total.
 */
export interface Limits { perTrade: number; dayLoss: number; totalLoss: number; maxOpen: number; maxImpactPct: number; reserveSol: number }
export interface Position { raw: string; costUsd: number; at: string; name: string }
export interface Op { at: string; kind: 'compra' | 'venta' | 'retiro' | 'apagado' | 'encendido' | 'bloqueo' | 'desbloqueo' | 'rechazo'; mint?: string; usd?: number; pnl?: number; ok: boolean; sig?: string; note?: string; by?: string }
export interface State {
  version: 1;
  off: boolean; offReason: string;
  /** Bloqueo por pérdida total: solo se quita con FIRMANTE_DESBLOQUEO en el firmante (no desde el avatar). */
  locked: boolean; lockedAt: string; unlockUsed: string;
  /** Pérdida o ganancia realizada desde el último desbloqueo (USD). */
  net: number;
  positions: Record<string, Position>;
  days: Record<string, { net: number; spent: number; buys: number }>;
  ops: Op[];
}

export const emptyState = (): State => ({ version: 1, off: false, offReason: '', locked: false, lockedAt: '', unlockUsed: '', net: 0, positions: {}, days: {}, ops: [] });

export function dayKey(now: Date, tz = 'America/Bogota'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
const day = (s: State, key: string) => (s.days[key] ??= { net: 0, spent: 0, buys: 0 });
const round = (v: number) => Math.round(v * 100) / 100;

/** '' si la compra se permite; si no, el motivo (en español, para el avatar y la bitácora). */
export function buyRefusal(s: State, mint: string, usd: number, l: Limits, now: Date, tz?: string): string {
  if (s.locked) return `bloqueado por pérdida total (${-round(s.net)} USD de un máximo de ${l.totalLoss}): solo Javier lo desbloquea en el firmante`;
  if (s.off) return `el bot está apagado${s.offReason ? ` (${s.offReason})` : ''}`;
  if (!Number.isFinite(usd) || usd <= 0) return 'monto inválido';
  if (usd > l.perTrade) return `pasa el tope por operación (${l.perTrade} USD)`;
  if (s.positions[mint]) return 'ya hay una posición abierta en ese token';
  if (Object.keys(s.positions).length >= l.maxOpen) return `ya hay ${l.maxOpen} posiciones abiertas`;
  const d = day(s, dayKey(now, tz));
  if (d.net <= -l.dayLoss) return `se alcanzó la pérdida máxima del día (${l.dayLoss} USD)`;
  if (d.net - usd < -l.dayLoss && d.net < 0) return `esta compra podría pasar la pérdida máxima del día (${l.dayLoss} USD; hoy van ${round(d.net)})`;
  return '';
}

export function noteBuy(s: State, mint: string, name: string, raw: string, costUsd: number, sig: string, now: Date, tz?: string) {
  s.positions[mint] = { raw, costUsd: round(costUsd), at: now.toISOString(), name: name.slice(0, 40) };
  const d = day(s, dayKey(now, tz)); d.spent = round(d.spent + costUsd); d.buys++;
  log(s, { at: now.toISOString(), kind: 'compra', mint, usd: round(costUsd), ok: true, sig });
}

/** Anota una venta (de toda la posición) y, si la pérdida total llega al tope, bloquea. Devuelve la ganancia o pérdida. */
export function noteSell(s: State, mint: string, receivedUsd: number, sig: string, l: Limits, now: Date, tz?: string): number {
  const p = s.positions[mint]; if (!p) return 0;
  const pnl = round(receivedUsd - p.costUsd);
  delete s.positions[mint];
  const d = day(s, dayKey(now, tz)); d.net = round(d.net + pnl);
  s.net = round(s.net + pnl);
  log(s, { at: now.toISOString(), kind: 'venta', mint, usd: round(receivedUsd), pnl, ok: true, sig });
  if (s.net <= -l.totalLoss && !s.locked) { s.locked = true; s.lockedAt = now.toISOString(); log(s, { at: now.toISOString(), kind: 'bloqueo', ok: true, note: `pérdida total ${-s.net} USD` }); }
  return pnl;
}

/** FIRMANTE_DESBLOQUEO con un valor nuevo (distinto del último usado) quita el bloqueo y empieza la cuenta de cero. */
export function maybeUnlock(s: State, token: string, now: Date): boolean {
  if (!s.locked || !token || token === s.unlockUsed) return false;
  s.locked = false; s.unlockUsed = token; s.net = 0;
  log(s, { at: now.toISOString(), kind: 'desbloqueo', ok: true });
  return true;
}

export function log(s: State, op: Op) { s.ops.unshift(op); if (s.ops.length > 300) s.ops.length = 300; }

/** Lamports que se pueden retirar dejando la reserva para comisiones. */
export function withdrawable(balanceLamports: bigint, reserveSol: number): bigint {
  const keep = BigInt(Math.round(reserveSol * 1e9));
  return balanceLamports > keep ? balanceLamports - keep : 0n;
}
