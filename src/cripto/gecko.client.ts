/**
 * GeckoTerminal (API pública, sin clave): https://api.geckoterminal.com/api/v2, versión por cabecera
 * `Accept: application/json;version=20230203`. Leído el 2026-12-18 en su especificación (docs/v2/swagger.json):
 * ~10 llamadas por minuto, datos con caché de 1 minuto. Por eso aquí hay un tope propio (CRIPTO_GECKO_POR_MINUTO, 8)
 * y memoria de 60 s (velas: 5 min).
 * Campos de `/tokens/{mint}/info` usados y vistos en una llamada real (no todos están en la especificación): name, symbol,
 * image_url, holders.{count, distribution_percentage.top_10}, mint_authority, freeze_authority ("yes"/"no"),
 * developer_address, developer_holding_percentage, is_honeypot, gt_score.
 */
const BASE = 'https://api.geckoterminal.com/api/v2';
const HEADERS = { Accept: 'application/json;version=20230203' };

export interface TokenSnapshot {
  mint: string; name: string; symbol: string; image?: string;
  priceUsd?: number; liquidityUsd?: number; marketCapUsd?: number; change: { h1?: number; h6?: number; h24?: number };
  pool?: string; dex?: string; poolCreatedAt?: string; ageHours?: number;
  holders?: number; top10?: number; mintAuthority?: boolean; freezeAuthority?: boolean;
  developer?: string; developerHolding?: number; honeypot?: string; gtScore?: number;
  at: string;
}
export type Range = '1h' | '24h' | '7d';
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }

const num = (v: unknown) => { const n = Number(v); return v === null || v === undefined || v === '' || !Number.isFinite(n) ? undefined : n; };
const yesNo = (v: unknown) => (v === 'yes' ? true : v === 'no' ? false : undefined);
const text = (v: unknown, max = 80) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

export class Gecko {
  private calls: number[] = [];
  private cache = new Map<string, { at: number; data: unknown }>();
  constructor(private readonly perMinute = 8, private readonly f: typeof fetch = fetch) {}

  private async get(path: string, keep = 60_000): Promise<any> {
    const hit = this.cache.get(path); if (hit && Date.now() - hit.at < keep) return hit.data;
    this.calls = this.calls.filter((t) => Date.now() - t < 60_000);
    if (this.calls.length >= this.perMinute) throw new Error('GeckoTerminal: tope de consultas por minuto, espera un momento');
    this.calls.push(Date.now());
    const r = await this.f(BASE + path, { headers: HEADERS, signal: AbortSignal.timeout(12_000) });
    if (r.status === 404) { this.cache.set(path, { at: Date.now(), data: null }); return null; }
    if (!r.ok) throw new Error(`GeckoTerminal respondió ${r.status}`);
    const j = await r.json(); this.cache.set(path, { at: Date.now(), data: j }); if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value!);
    return j;
  }

  /** Consultas que quedan en este minuto (la escucha no empieza una vuelta si no le alcanza). */
  room(): number { this.calls = this.calls.filter((t) => Date.now() - t < 60_000); return Math.max(0, this.perMinute - this.calls.length); }

  /** Pools en tendencia de Solana (`/networks/solana/trending_pools`, leído en su especificación el 2026-12-18): JSON tal cual. */
  trending(duration: '5m' | '1h' | '6h' | '24h'): Promise<any> { return this.get(`/networks/solana/trending_pools?duration=${duration}&page=1`, 4 * 60_000); }

  /** Ficha del token: datos del token + su pool con más liquidez. null si GeckoTerminal no lo conoce. */
  async snapshot(mint: string): Promise<TokenSnapshot | null> {
    const [info, pools] = await Promise.all([this.get(`/networks/solana/tokens/${mint}/info`), this.get(`/networks/solana/tokens/${mint}/pools?page=1&sort=h24_volume_usd_liquidity_desc`)]);
    const a = info?.data?.attributes, p = pools?.data?.[0], pa = p?.attributes;
    if (!a && !pa) return null;
    const created = pa?.pool_created_at ? Date.parse(pa.pool_created_at) : NaN;
    const ch = pa?.price_change_percentage ?? {};
    return {
      mint, name: text(a?.name ?? pa?.name, 60) || 'sin nombre', symbol: text(a?.symbol, 20),
      image: /^https:\/\//.test(String(a?.image_url ?? '')) ? String(a.image_url) : undefined,
      priceUsd: num(pa?.base_token_price_usd), liquidityUsd: num(pa?.reserve_in_usd), marketCapUsd: num(pa?.market_cap_usd) ?? num(pa?.fdv_usd),
      change: { h1: num(ch.h1), h6: num(ch.h6), h24: num(ch.h24) },
      pool: pa?.address ? String(pa.address) : undefined, dex: p?.relationships?.dex?.data?.id ? text(p.relationships.dex.data.id, 40) : undefined,
      poolCreatedAt: Number.isFinite(created) ? new Date(created).toISOString() : undefined, ageHours: Number.isFinite(created) ? Math.max(0, (Date.now() - created) / 3_600_000) : undefined,
      holders: num(a?.holders?.count), top10: num(a?.holders?.distribution_percentage?.top_10),
      mintAuthority: yesNo(a?.mint_authority), freezeAuthority: yesNo(a?.freeze_authority),
      developer: a?.developer_address ? text(a.developer_address, 50) : undefined, developerHolding: num(a?.developer_holding_percentage),
      honeypot: a?.is_honeypot === undefined || a?.is_honeypot === null ? undefined : text(a.is_honeypot, 20), gtScore: num(a?.gt_score),
      at: new Date().toISOString(),
    };
  }

  /** Velas del pool desde un momento (para la gráfica de una posición en papel): cada 15 min si es de menos de un día, cada hora hasta 7 días, cada 4 h después. */
  async since(pool: string, fromMs: number, now = Date.now()): Promise<Candle[]> {
    const hours = Math.max(1, (now - fromMs) / 3_600_000);
    const [tf, agg, step] = hours <= 24 ? ['minute', 15, 0.25] : hours <= 168 ? ['hour', 1, 1] : ['hour', 4, 4];
    const limit = Math.min(500, Math.ceil(hours / step) + 2);
    const j = await this.get(`/networks/solana/pools/${pool}/ohlcv/${tf}?aggregate=${agg}&limit=${limit}&currency=usd`, 5 * 60_000);
    const list: unknown[] = j?.data?.attributes?.ohlcv_list ?? [];
    const from = Math.floor(fromMs / 1000) - step * 3600;
    return list.filter((r): r is number[] => Array.isArray(r) && r.length >= 6 && r.every((x) => Number.isFinite(Number(x))))
      .map((r) => ({ t: Number(r[0]), o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5]) })).filter((c) => c.t >= from).sort((x, y) => x.t - y.t);
  }

  /** Velas del pool: 1 h (minuto a minuto), 24 h (cada 15 min), 7 d (cada 4 h). Más antiguo primero. */
  async candles(pool: string, range: Range): Promise<Candle[]> {
    const [tf, agg, limit] = range === '1h' ? ['minute', 1, 60] : range === '24h' ? ['minute', 15, 96] : ['hour', 4, 42];
    const j = await this.get(`/networks/solana/pools/${pool}/ohlcv/${tf}?aggregate=${agg}&limit=${limit}&currency=usd`, 5 * 60_000);
    const list: unknown[] = j?.data?.attributes?.ohlcv_list ?? [];
    return list.filter((r): r is number[] => Array.isArray(r) && r.length >= 6 && r.every((x) => Number.isFinite(Number(x))))
      .map((r) => ({ t: Number(r[0]), o: Number(r[1]), h: Number(r[2]), l: Number(r[3]), c: Number(r[4]), v: Number(r[5]) })).sort((x, y) => x.t - y.t);
  }
}
