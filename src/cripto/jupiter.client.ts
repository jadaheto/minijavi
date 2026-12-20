/**
 * Jupiter Swap V2, SOLO COTIZACIÓN (X3a, aprobada el 2026-12-18). Documentación leída ese día en developers.jup.ag
 * (swap/order, swap, order-and-execute, portal/rate-limits): `GET https://api.jup.ag/swap/v2/order` con `inputMint`,
 * `outputMint`, `amount` (unidad mínima del token de entrada). Sin `taker` la respuesta es SOLO la cotización
 * (`transaction: null`): no hay transacción que firmar ni dinero que se mueva. Clave opcional en `x-api-key`
 * (sin clave: 0,5 por segundo, 30 por minuto). Esta clase nunca llama a /execute ni pide transacciones.
 */
export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const BASE = 'https://api.jup.ag/swap/v2';

export interface Quote { inAmount: string; outAmount: string; inUsd?: number; outUsd?: number; priceImpact?: number; feeBps?: number; router?: string }

const num = (v: unknown) => { const n = Number(v); return v === null || v === undefined || v === '' || !Number.isFinite(n) ? undefined : n; };

export class Jupiter {
  private calls: number[] = [];
  constructor(private readonly key = '', private readonly f: typeof fetch = fetch) {}
  /** Tope propio por debajo del de Jupiter (sin clave 30 por minuto). */
  private get perMinute() { return this.key ? 55 : 24; }
  /** Cotizaciones que quedan en este minuto (la vigilancia rápida no empieza una vuelta que no pueda terminar). */
  room(): number { this.calls = this.calls.filter((t) => Date.now() - t < 60_000); return Math.max(0, this.perMinute - this.calls.length); }

  /** Cotización de `amount` (unidad mínima) de `input` a `output`. Lanza con un motivo claro si no hay ruta o falla. */
  async quote(input: string, output: string, amount: string, signal?: AbortSignal): Promise<Quote> {
    if (!/^\d{1,30}$/.test(amount) || amount === '0') throw new Error('monto inválido para cotizar');
    this.calls = this.calls.filter((t) => Date.now() - t < 60_000);
    if (this.calls.length >= this.perMinute) throw new Error('Jupiter: tope de cotizaciones por minuto, espera un momento');
    this.calls.push(Date.now());
    const qs = new URLSearchParams({ inputMint: input, outputMint: output, amount }); // sin taker: solo cotización
    const r = await this.f(`${BASE}/order?${qs}`, { headers: this.key ? { 'x-api-key': this.key } : {}, signal: signal ?? AbortSignal.timeout(10_000) });
    const j: any = await r.json().catch(() => ({}));
    if (r.status === 429) throw new Error('Jupiter pide esperar (429)');
    if (!r.ok) throw new Error(`Jupiter respondió ${r.status}${j?.error ? `: ${String(j.error).slice(0, 120)}` : ''}`);
    if (!j?.outAmount || !/^\d+$/.test(String(j.outAmount)) || j.outAmount === '0') throw new Error(`Jupiter no encontró ruta${j?.errorMessage ? `: ${String(j.errorMessage).slice(0, 120)}` : ''}`);
    return { inAmount: String(j.inAmount ?? amount), outAmount: String(j.outAmount), inUsd: num(j.inUsdValue), outUsd: num(j.outUsdValue), priceImpact: num(j.priceImpact), feeBps: num(j.feeBps), router: typeof j.router === 'string' ? j.router.slice(0, 20) : undefined };
  }

  /** Comprar con `usd` dólares (en USDC): cuántos tokens (unidad mínima) daría y cuánto valen al precio de mercado. */
  buy(mint: string, usd: number, signal?: AbortSignal) { return this.quote(USDC, mint, String(Math.round(usd * 1e6)), signal); }
  /** Vender `raw` tokens (unidad mínima, tal como salió la compra): cuántos dólares (USDC) llegarían de verdad. */
  async sell(mint: string, raw: string, signal?: AbortSignal): Promise<Quote & { usd: number }> {
    const q = await this.quote(mint, USDC, raw, signal);
    return { ...q, usd: Math.round((Number(q.outAmount) / 1e6) * 100) / 100 };
  }
}
