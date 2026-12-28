/**
 * Fusible de límites del modo cripto (2026-12-28). TypeScript puro: sin modelo y sin red. Corre DESPUÉS del comité y de
 * Jev, y es lo único que decide si se abre una posición nueva y de qué tamaño: ningún texto de un modelo cambia una talla.
 * Entrada: la decisión del comité, las posiciones abiertas, la bitácora de operaciones y los límites. Salida: PASS o
 * BLOCK, con el motivo y todos los números. Las SALIDAS nunca pasan por aquí ni leen los límites.
 */
export interface Limits {
  bank_usd: number; ticket_pct: number; max_abiertas: number; stop_diario_pct: number; stop_semanal_pct: number;
  perdidas_seguidas: number; tope_costos_pct: number; tope_pool_pct: number; horario: string; zona: string;
}
export const LIMIT_KEYS = ['bank_usd', 'ticket_pct', 'max_abiertas', 'stop_diario_pct', 'stop_semanal_pct', 'perdidas_seguidas', 'tope_costos_pct', 'tope_pool_pct'] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
/** Techos FIJOS: ningún archivo puede subirlos. Un token, como máximo el 15 % del banco; todo lo abierto, el 30 %. */
export const CEIL = { tokenPct: 15, totalPct: 30 } as const;
export const PAUSE_HOURS = 24, HALF_TICKETS = 10;
const RANGE: Record<LimitKey, [number, number]> = { bank_usd: [1, 10_000_000], ticket_pct: [0.1, 100], max_abiertas: [1, 50], stop_diario_pct: [0.1, 100], stop_semanal_pct: [0.1, 100], perdidas_seguidas: [1, 50], tope_costos_pct: [0.1, 100], tope_pool_pct: [0.01, 100] };
const HOURS = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/;
const mins = (h: string, m: string) => Number(h) * 60 + Number(m);
const validZone = (z: string) => { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch { return false; } };

/** Los límites de UNA estrategia. Si falta un número o algo no cuadra, no hay límites (y el fusible bloquea). */
export function parseLimits(raw: unknown): Limits | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>, out: Record<string, unknown> = {};
  for (const k of LIMIT_KEYS) { const v = o[k]; if (typeof v !== 'number' || !Number.isFinite(v) || v < RANGE[k][0] || v > RANGE[k][1]) return undefined; out[k] = v; }
  if (!Number.isInteger(out.max_abiertas) || !Number.isInteger(out.perdidas_seguidas)) return undefined;
  if (typeof o.horario !== 'string' || !HOURS.test(o.horario) || typeof o.zona !== 'string' || !validZone(o.zona)) return undefined;
  return { ...(out as unknown as Limits), horario: o.horario, zona: o.zona };
}
/** El archivo completo: una entrada por estrategia. Una sola mala lo invalida todo. */
export function parseLimitsFile(text: string): Record<string, Limits> | undefined {
  let raw: unknown; try { raw = JSON.parse(text); } catch { return undefined; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, Limits> = {};
  for (const [name, v] of Object.entries(raw as Record<string, unknown>)) { if (!/^[a-z0-9_-]{1,40}$/.test(name)) return undefined; const l = parseLimits(v); if (!l) return undefined; out[name] = l; }
  return Object.keys(out).length ? out : undefined;
}
/** Minutos de la ventana «HH:MM-HH:MM» (inicio y fin; si el fin es menor, cruza la medianoche). */
const win = (h: string) => { const m = HOURS.exec(h)!; return [mins(m[1], m[2]), mins(m[3], m[4])] as const; };
const inside = (h: string, minute: number) => { const [a, b] = win(h); return a <= b ? minute >= a && minute <= b : minute >= a || minute <= b; };
/** El más estricto de dos juegos de límites, número por número. En el horario, la ventana más corta que quede dentro de las dos. */
export function stricter(a: Limits, b: Limits): Limits {
  const out = { ...a } as Limits;
  for (const k of LIMIT_KEYS) out[k] = Math.min(a[k], b[k]);
  if (a.zona !== b.zona) { out.zona = b.zona; out.horario = b.horario; return out; }
  const [a1, a2] = win(a.horario), [b1, b2] = win(b.horario);
  if (a1 <= a2 && b1 <= b2) { const s = Math.max(a1, b1), e = Math.min(a2, b2); out.horario = s <= e ? `${fmt(s)}-${fmt(e)}` : '00:00-00:00'; }
  else out.horario = len(a1, a2) <= len(b1, b2) ? a.horario : b.horario;
  return out;
}
const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const len = (s: number, e: number) => (s <= e ? e - s : 1440 - s + e);
/** ¿`next` es más estricto o igual que `cur` en ese campo? (para «endurecer» por voz) */
export function isStricter(key: LimitKey | 'horario', cur: Limits, value: number | string): boolean {
  if (key === 'horario') { if (typeof value !== 'string' || !HOURS.test(value)) return false; const [s, e] = win(value), [cs, ce] = win(cur.horario); return s <= e && cs <= ce && s >= cs && e <= ce; }
  return typeof value === 'number' && Number.isFinite(value) && value >= RANGE[key][0] && value <= cur[key] && (key !== 'max_abiertas' && key !== 'perdidas_seguidas' || Number.isInteger(value));
}

export interface FuseTrade { mint: string; usd: number; at_in: string; at_out?: string; pnl?: number; open: boolean }
export interface FuseInput {
  strategy: string; mint: string;
  /** Decisión final del comité + Jev. Sin verde no hay posición, salvo que la pida Javier a mano (queda anotado). */
  light: 'verde' | 'amarillo' | 'rojo' | '';
  manual?: boolean; requestedUsd?: number;
  liquidityUsd?: number | null; costPct?: number | null;
  trades: FuseTrade[]; limits?: Limits; now: Date; kill?: boolean; paused?: boolean;
}
export interface FuseResult { verdict: 'PASS' | 'BLOCK'; reason: string; code: string; size_usd: number; numbers: Record<string, number | string> }

const r2 = (n: number) => Math.round(n * 100) / 100;
function clock(now: Date, zone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
const dayOf = (iso: string, zone: string) => clock(new Date(iso), zone).day;

/** La racha: cada vez que se juntan N pérdidas seguidas hay 24 h sin tickets y luego 10 tickets a media talla. */
export function streakState(trades: FuseTrade[], n: number, now: number): { pausedUntil: number; halfLeft: number; streak: number } {
  const closed = trades.filter((t) => !t.open && t.at_out && typeof t.pnl === 'number').sort((a, b) => a.at_out!.localeCompare(b.at_out!));
  let streak = 0, pausedUntil = 0;
  for (const t of closed) {
    if (t.pnl! > 0) { streak = 0; continue; }
    if (++streak >= n) { pausedUntil = Date.parse(t.at_out!) + PAUSE_HOURS * 3600_000; streak = 0; }
  }
  if (!pausedUntil || now < pausedUntil) return { pausedUntil, halfLeft: pausedUntil ? HALF_TICKETS : 0, streak };
  const since = trades.filter((t) => Date.parse(t.at_in) >= pausedUntil).length;
  return { pausedUntil, halfLeft: Math.max(0, HALF_TICKETS - since), streak };
}

export function fuse(i: FuseInput): FuseResult {
  const numbers: Record<string, number | string> = { estrategia: i.strategy, semaforo: i.light || 'sin decisión', manual: i.manual ? 1 : 0 };
  const block = (code: string, reason: string): FuseResult => ({ verdict: 'BLOCK', code, reason, size_usd: 0, numbers });
  if (i.kill) return block('kill', 'KILL está activo: no se abre nada hasta que Javier lo quite');
  if (i.paused) return block('pausa', 'el modo cripto está en pausa: no hay posiciones nuevas');
  const L = i.limits;
  if (!L) return block('sin_limites', 'los límites no se pudieron leer o les falta un número: no se abre ninguna posición nueva');
  const bank = L.bank_usd, open = i.trades.filter((t) => t.open), openUsd = r2(open.reduce((s, t) => s + t.usd, 0)), now = i.now.getTime(), c = clock(i.now, L.zona);
  Object.assign(numbers, { banco_usd: bank, abiertas: open.length, max_abiertas: L.max_abiertas, abierto_usd: openUsd, hora: fmt(c.minute), horario: L.horario });
  if (i.light !== 'verde') { if (!i.manual) return block('comite', `el comité y Jev no dieron verde (${i.light || 'sin decisión'})`); numbers.contra_comite = 1; }
  if (!inside(L.horario, c.minute)) return block('horario', `fuera del horario ${L.horario} (${L.zona})`);
  if (open.some((t) => t.mint === i.mint)) return block('repetido', 'ya hay una posición abierta en ese token');
  if (open.length >= L.max_abiertas) return block('abiertas', `ya hay ${open.length} posiciones abiertas (máximo ${L.max_abiertas})`);
  // Pérdidas del día y de los últimos 7 días, contra el banco.
  const closed = i.trades.filter((t) => !t.open && t.at_out && typeof t.pnl === 'number');
  const dayPnl = r2(closed.filter((t) => dayOf(t.at_out!, L.zona) === c.day).reduce((s, t) => s + t.pnl!, 0));
  const weekPnl = r2(closed.filter((t) => now - Date.parse(t.at_out!) < 7 * 86400_000).reduce((s, t) => s + t.pnl!, 0));
  Object.assign(numbers, { pnl_dia_usd: dayPnl, tope_dia_usd: -r2(bank * L.stop_diario_pct / 100), pnl_7d_usd: weekPnl, tope_7d_usd: -r2(bank * L.stop_semanal_pct / 100) });
  if (dayPnl <= -bank * L.stop_diario_pct / 100) return block('stop_diario', `se llegó a la pérdida máxima del día (${dayPnl} USD)`);
  if (weekPnl <= -bank * L.stop_semanal_pct / 100) return block('stop_semanal', `se llegó a la pérdida máxima de 7 días (${weekPnl} USD)`);
  const st = streakState(i.trades, L.perdidas_seguidas, now);
  Object.assign(numbers, { racha_perdidas: st.streak, tickets_media_talla: st.halfLeft });
  if (st.pausedUntil && now < st.pausedUntil) { numbers.pausa_hasta = new Date(st.pausedUntil).toISOString(); return block('racha', `${L.perdidas_seguidas} pérdidas seguidas: ${PAUSE_HOURS} h sin posiciones nuevas`); }
  // La talla la pone el fusible: el ticket, a media talla tras una racha, recortado por el pool y por los techos fijos.
  let size = bank * Math.min(L.ticket_pct, CEIL.tokenPct) / 100;
  if (st.halfLeft > 0) size /= 2;
  if (i.manual && typeof i.requestedUsd === 'number' && i.requestedUsd > 0) size = Math.min(size, i.requestedUsd);
  if (!(typeof i.liquidityUsd === 'number' && i.liquidityUsd > 0)) return block('sin_liquidez', 'no se conoce la liquidez del pool: no se puede medir el tope');
  const poolCap = i.liquidityUsd * L.tope_pool_pct / 100, room = bank * CEIL.totalPct / 100 - openUsd;
  Object.assign(numbers, { ticket_usd: r2(size), liquidez_usd: r2(i.liquidityUsd), tope_pool_usd: r2(poolCap), cupo_total_usd: r2(room), techo_token_pct: CEIL.tokenPct, techo_total_pct: CEIL.totalPct });
  size = Math.min(size, poolCap, room);
  if (!(size >= 1)) return block(room < 1 ? 'techo_total' : 'pool', room < 1 ? `lo abierto ya llega al ${CEIL.totalPct} % del banco` : 'el pool es demasiado pequeño para una posición');
  if (typeof i.costPct === 'number' && Number.isFinite(i.costPct)) { numbers.costos_pct = r2(i.costPct); numbers.tope_costos_pct = L.tope_costos_pct; if (i.costPct > L.tope_costos_pct) return block('costos', `entrar y salir costaría ${r2(i.costPct)} % (tope ${L.tope_costos_pct} %)`); }
  else numbers.costos_pct = 'sin dato';
  return { verdict: 'PASS', code: 'ok', reason: st.halfLeft > 0 ? 'pasa, a media talla tras una racha de pérdidas' : 'pasa', size_usd: r2(size), numbers };
}
