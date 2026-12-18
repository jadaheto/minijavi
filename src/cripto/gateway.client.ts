import { Logger } from '@nestjs/common';
import { bondingCurve } from './solana';

/**
 * Cliente del gateway MCP de PumpGrok (`services/desk-gateway`, JSON-RPC 2.0 en POST /mcp/<asiento>, token por asiento en
 * `Authorization: Bearer`). Leído en su código el 2026-12-18 (commit 0026fd9).
 *
 * SOLO LECTURA, impuesto aquí y no en el gateway: de cada asiento solo se usan las herramientas de esta lista. Fuera quedan
 * `journal_append`, `desk_memory_retain`, `desk_event_emit`, `desk_doctor` (escriben en el disco del gateway) y, como no se
 * configuran sus tokens, los asientos sniper/exit (`exec_place`) y risk (`risk_kill_switch`). Una herramienta nueva que
 * aparezca en el gateway NO se usa hasta agregarla aquí.
 */
export const READ_TOOLS: Record<string, string[]> = {
  rug: ['onchain_authorities', 'onchain_token_metadata', 'onchain_top_holders', 'onchain_lp_status', 'market_price', 'market_liquidity', 'safety_score_report'],
  scout: ['market_trades', 'market_holders_snapshot'],
  whale: ['onchain_deployer_history', 'onchain_large_transfers'],
};
/** Herramientas que piden la cuenta de la curva de pump.fun: el servidor la calcula del mint (PumpGrok no lo hace). */
const NEEDS_CURVE = new Set(['market_price', 'market_liquidity', 'onchain_lp_status', 'safety_score_report']);

export interface GatewayTool { name: string; seat: string; description: string; inputSchema: Record<string, unknown> }
export interface GatewayResult { ok: boolean; data?: unknown; error?: string; ms: number }

export class DeskGateway {
  private readonly log = new Logger('DeskGateway');
  private tools?: { at: number; list: GatewayTool[] };
  constructor(private readonly url: string, private readonly tokens: Record<string, string>, private readonly f: typeof fetch = fetch) {}

  get configured() { return !!this.url && Object.keys(this.tokens).length > 0; }

  private async rpc(seat: string, method: string, params: unknown, ms: number): Promise<any> {
    const token = this.tokens[seat]; if (!token) throw new Error(`el asiento ${seat} no tiene token`);
    const r = await this.f(`${this.url}/mcp/${seat}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error(`el gateway respondió ${r.status}`);
    const j: any = await r.json();
    if (j?.error) throw new Error(String(j.error.message ?? 'error del gateway').slice(0, 200));
    return j?.result;
  }

  /** Las herramientas de lectura que de verdad ofrece el gateway (las de READ_TOOLS que aparecen en su tools/list). */
  async list(): Promise<GatewayTool[]> {
    if (this.tools && Date.now() - this.tools.at < 10 * 60_000) return this.tools.list;
    const list: GatewayTool[] = [], seen = new Set<string>();
    for (const seat of Object.keys(READ_TOOLS)) {
      if (!this.tokens[seat]) continue;
      try {
        const r = await this.rpc(seat, 'tools/list', {}, 10_000);
        for (const t of r?.tools ?? []) {
          if (!READ_TOOLS[seat].includes(t?.name) || seen.has(t.name)) continue;
          seen.add(t.name);
          const schema = JSON.parse(JSON.stringify(t.inputSchema ?? { type: 'object' }));
          if (NEEDS_CURVE.has(t.name) && schema?.properties?.curve_account) { delete schema.properties.curve_account; schema.required = (schema.required ?? []).filter((x: string) => x !== 'curve_account'); }
          list.push({ name: t.name, seat, description: String(t.description ?? '').slice(0, 600), inputSchema: schema });
        }
      } catch (e) { this.log.warn(`gateway: no se pudo listar el asiento ${seat}: ${(e as Error).message}`); }
    }
    if (list.length) this.tools = { at: Date.now(), list };
    return list;
  }

  /** Llama UNA herramienta de lectura. Lo que no esté en READ_TOOLS no se envía nunca. */
  async call(name: string, args: Record<string, unknown>, ms = 30_000): Promise<GatewayResult> {
    const t0 = Date.now(), seat = Object.keys(READ_TOOLS).find((s) => READ_TOOLS[s].includes(name) && this.tokens[s]);
    if (!seat) return { ok: false, error: `herramienta no permitida: ${String(name).slice(0, 60)}`, ms: 0 };
    const a: Record<string, unknown> = { ...(args ?? {}) };
    if (NEEDS_CURVE.has(name) && typeof a.mint === 'string' && !a.curve_account) { const c = bondingCurve(a.mint); if (c) a.curve_account = c; }
    try {
      const r = await this.rpc(seat, 'tools/call', { name, arguments: a }, ms);
      const text = String(r?.content?.[0]?.text ?? '');
      if (r?.isError) return { ok: false, error: `${r.code ?? 'error'}: ${text.slice(0, 300)}`, ms: Date.now() - t0 };
      let data: unknown = text; try { data = JSON.parse(text); } catch { /* texto */ }
      return { ok: true, data, ms: Date.now() - t0 };
    } catch (e) { return { ok: false, error: (e as Error).message, ms: Date.now() - t0 }; }
  }

  async health(): Promise<boolean> {
    try { const r = await this.f(`${this.url}/healthz`, { signal: AbortSignal.timeout(5000) }); return r.ok; } catch { return false; }
  }
}
