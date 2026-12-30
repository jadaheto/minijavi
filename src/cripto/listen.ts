/**
 * Modo cripto, etapa X1 (escucha) y X2 (papel automático). Plan aprobado por Javier el 2026-12-18 con los valores propuestos.
 * Funciones puras: qué pools pasan el filtro, cuándo se cierra sola una posición en papel, qué vigilar en una posición
 * abierta y si el papel ya justifica pensar en dinero real. Nada de esto mueve dinero ni firma nada.
 */
import { TokenSnapshot } from './gecko.client';
import { cleanMint } from './solana';

export interface ListenRules {
  /** Liquidez mínima del pool en dólares (20.000). */
  minLiq: number;
  /** Edad mínima del pool en horas (6) y máxima en días (7: "tokens nuevos"). */
  minHours: number; maxDays: number;
  /** Top 10 de holders por debajo de este % (40). */
  maxTop10: number;
}
export interface PaperRules { usd: number; stopPct: number; takePct: number; hours: number; maxOpen: number }

/** Lo que trae un pool de la lista de tendencias de GeckoTerminal, ya leído. */
export interface PoolLite { mint: string; name: string; pool: string; liquidityUsd?: number; ageHours?: number; quote: string }

/** SOL envuelto y estables: si son el token base, el pool no es de un token nuevo. */
const NOT_NEW = new Set([
  'So11111111111111111111111111111111111111112', // SOL envuelto
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
]);

/** Lee la respuesta de `/networks/solana/trending_pools`. Lo que no tenga la forma esperada se descarta. */
export function readPools(json: any, now = Date.now()): PoolLite[] {
  const out: PoolLite[] = [];
  for (const p of Array.isArray(json?.data) ? json.data : []) {
    const a = p?.attributes ?? {}, rel = p?.relationships ?? {};
    const base = String(rel?.base_token?.data?.id ?? '').replace(/^solana_/, ''), quote = String(rel?.quote_token?.data?.id ?? '').replace(/^solana_/, '');
    const mint = cleanMint(base); if (!mint) continue;
    const created = Date.parse(String(a.pool_created_at ?? '')), liq = Number(a.reserve_in_usd);
    out.push({ mint, name: String(a.name ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 60), pool: String(a.address ?? '').slice(0, 60), quote,
      liquidityUsd: Number.isFinite(liq) ? liq : undefined, ageHours: Number.isFinite(created) ? Math.max(0, (now - created) / 3_600_000) : undefined });
  }
  return out;
}

/** Primer filtro, con lo que trae la lista (sin gastar consultas): liquidez y edad. Devuelve '' si pasa o el motivo. */
export function prefilter(p: PoolLite, r: ListenRules): string {
  if (NOT_NEW.has(p.mint)) return 'es SOL o una moneda estable';
  if (p.liquidityUsd === undefined || p.liquidityUsd < r.minLiq) return `liquidez menor a ${r.minLiq} USD`;
  if (p.ageHours === undefined) return 'sin fecha de creación';
  if (p.ageHours < r.minHours) return `tiene menos de ${r.minHours} horas`;
  if (p.ageHours > r.maxDays * 24) return `tiene más de ${r.maxDays} días`;
  return '';
}

/** Segundo filtro, con la ficha del token: autoridades cerradas, top 10, honeypot. Si un dato falta, NO pasa (se va por lo seguro). */
export function tokenFilter(s: TokenSnapshot | null, r: ListenRules): string {
  if (!s) return 'GeckoTerminal no conoce el token';
  if (s.mintAuthority !== false) return s.mintAuthority ? 'la autoridad de emisión sigue abierta' : 'no se sabe si la autoridad de emisión está cerrada';
  if (s.freezeAuthority !== false) return s.freezeAuthority ? 'la autoridad de congelar sigue abierta' : 'no se sabe si la autoridad de congelar está cerrada';
  if (s.top10 === undefined) return 'no se sabe cuánto tienen los 10 mayores';
  if (s.top10 >= r.maxTop10) return `los 10 mayores tienen ${Math.round(s.top10)} % (tope ${r.maxTop10} %)`;
  if (s.honeypot && /^(yes|true|si|sí)$/i.test(s.honeypot)) return 'GeckoTerminal lo marca como honeypot';
  if (s.liquidityUsd !== undefined && s.liquidityUsd < r.minLiq) return `liquidez menor a ${r.minLiq} USD`;
  return '';
}

/**
 * ¿El descarte fue por un DATO QUE FALTA (GeckoTerminal no trajo la autoridad o el top 10) y no por un riesgo visto?
 * Esos no se dan por descartados 24 h: se vuelven a mirar (el dato suele aparecer más tarde).
 */
export const missingData = (why: string) => /^no se sabe|no conoce el token/i.test(why);
/** Cada cuánto se reintenta un token sin dato, y cuántas veces en 24 h antes de dejarlo hasta mañana. */
export const RETRY_MS = 60 * 60_000, RETRY_MAX = 3;
/**
 * Qué tokens se saltan en esta vuelta, a partir de las filas de `cripto_seen` de los últimos 7 días:
 * analizado → 7 días; descartado por un riesgo → 24 h; sin dato → 1 h, y tras 3 intentos en 24 h, hasta que pasen.
 */
export function seenSet(rows: { mint: string; stage: string; at: string; reason?: string }[], now = Date.now()): Set<string> {
  const out = new Set<string>(), tries = new Map<string, number>();
  for (const r of rows) {
    const age = now - Date.parse(r.at); if (!Number.isFinite(age)) continue;
    if (r.stage === 'analizado') { if (age < 7 * 86_400_000) out.add(r.mint); continue; }
    if (age >= 86_400_000) continue;
    if (r.stage !== 'sin_dato' && !missingData(r.reason ?? '')) { out.add(r.mint); continue; } // también los «no se sabe…» guardados antes de este cambio
    if (age < RETRY_MS) out.add(r.mint);
    tries.set(r.mint, (tries.get(r.mint) ?? 0) + 1);
  }
  for (const [mint, n] of tries) if (n >= RETRY_MAX) out.add(mint);
  return out;
}

export type ExitReason = '' | 'perdida' | 'ganancia' | 'tiempo' | 'desaparecio' | 'parada';
export const EXIT_TEXT: Record<Exclude<ExitReason, ''>, string> = { parada: 'la cerraste con «cierra todo»', perdida: 'tocó el límite de pérdida', ganancia: 'llegó a la ganancia objetivo', tiempo: 'se cumplió el tiempo máximo', desaparecio: 'el pool desapareció de GeckoTerminal' };

/** ¿Se cierra sola la posición automática? Precio ausente no cierra (salvo que el pool lleve dos revisiones sin aparecer: eso lo decide quien llama). */
export function exitFor(priceIn: number, priceNow: number | undefined, openedAt: string, r: PaperRules, now = Date.now()): ExitReason {
  if (priceNow !== undefined && priceIn > 0) {
    const pct = ((priceNow - priceIn) / priceIn) * 100;
    if (pct <= -r.stopPct) return 'perdida';
    if (pct >= r.takePct) return 'ganancia';
  }
  if (now - Date.parse(openedAt) >= r.hours * 3_600_000) return 'tiempo';
  return '';
}

/** Señales de la lista de seguimiento (para cualquier posición abierta): cada una se avisa una sola vez. */
export function watchAlerts(p: { liq_in: number | null; dev_in: number | null; price_in: number | null; auto: boolean }, s: TokenSnapshot): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  if (p.liq_in && s.liquidityUsd !== undefined && s.liquidityUsd <= p.liq_in * 0.6) out.push({ key: 'liquidez', text: `la liquidez cayó ${Math.round((1 - s.liquidityUsd / p.liq_in) * 100)} % desde que se abrió` });
  if (p.dev_in && p.dev_in >= 1 && s.developerHolding !== undefined && s.developerHolding <= p.dev_in * 0.5) out.push({ key: 'creador', text: `el creador bajó su parte de ${p.dev_in.toFixed(1)} % a ${s.developerHolding.toFixed(1)} %` });
  if (!p.auto && p.price_in && s.priceUsd !== undefined) {
    const pct = ((s.priceUsd - p.price_in) / p.price_in) * 100;
    if (pct <= -30) out.push({ key: 'baja', text: `el precio va ${Math.round(pct)} % desde la entrada` });
    else if (pct >= 30) out.push({ key: 'sube', text: `el precio va +${Math.round(pct)} % desde la entrada` });
  }
  return out;
}

/** ¿El papel automático justifica pensar en dinero real? (condición aprobada: 50 cerradas y ganancia neta positiva). */
export interface PaperStats { closed: number; open: number; net: number; realNet: number; realCount: number; wins: number; losses: number; winRate: number | null; worstStreak: number; byReason: Record<string, number>; ready: boolean; need: number }
export function paperStats(rows: { status: string; usd: number; price_in: number | null; price_out: number | null; exit_reason: string; q_out_usd?: number | null }[], need = 50): PaperStats {
  let closed = 0, open = 0, net = 0, wins = 0, losses = 0, streak = 0, worst = 0, realNet = 0, realCount = 0;
  const byReason: Record<string, number> = {};
  for (const r of rows) { // del más viejo al más nuevo
    if (r.status === 'abierta') { open++; continue; }
    if (r.status !== 'cerrada' || !r.price_in || r.price_out === null || r.price_out === undefined) continue;
    closed++; const pnl = Number(r.usd) * (Number(r.price_out) / Number(r.price_in)) - Number(r.usd); net += pnl;
    if (r.q_out_usd !== null && r.q_out_usd !== undefined && Number.isFinite(Number(r.q_out_usd))) { realNet += Number(r.q_out_usd) - Number(r.usd); realCount++; }
    if (r.exit_reason) byReason[r.exit_reason] = (byReason[r.exit_reason] ?? 0) + 1;
    if (pnl > 0) { wins++; streak = 0; } else { losses++; streak++; worst = Math.max(worst, streak); }
  }
  net = Math.round(net * 100) / 100; realNet = Math.round(realNet * 100) / 100;
  // Con cotizaciones reales (X3a), la condición también exige ganancia neta con lo que de verdad se habría recibido.
  return { closed, open, net, realNet, realCount, wins, losses, winRate: closed ? Math.round((wins / closed) * 1000) / 10 : null, worstStreak: worst, byReason, ready: closed >= need && net > 0 && (realCount === 0 || realNet > 0), need };
}
