/**
 * Cliente del FIRMANTE (X3b) desde el avatar. El avatar NO tiene la llave: le pide al firmante (servicio aparte, red
 * interna) estado, compra, venta, retiro a la dirección fija y apagado, con el token compartido FIRMANTE_TOKEN.
 * Los topes los aplica el firmante; aquí solo se traduce el resultado.
 */
export class FirmanteClient {
  constructor(private readonly url: string, private readonly token: string, private readonly f: typeof fetch = fetch) {}
  get configured() { return !!this.url && this.token.length >= 32; }
  private async call(method: 'GET' | 'POST', path: string, body?: unknown, by = 'avatar', ms = 20_000): Promise<any> {
    if (!this.configured) throw new Error('el firmante no está configurado (FIRMANTE_URL y FIRMANTE_TOKEN)');
    const r = await this.f(`${this.url}${path}`, { method, headers: { 'x-firmante-token': this.token, 'x-firmante-quien': by, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error ? String(j.error).slice(0, 300) : `el firmante respondió ${r.status}`);
    return j;
  }
  status() { return this.call('GET', '/estado'); }
  buy(mint: string, usd: number, name: string, by: string) { return this.call('POST', '/comprar', { mint, usd, name }, by, 90_000); }
  sell(mint: string, by: string) { return this.call('POST', '/vender', { mint }, by, 90_000); }
  withdraw(sol: number | undefined, by: string) { return this.call('POST', '/retirar', { sol }, by, 90_000); }
  off(motivo: string, by: string) { return this.call('POST', '/apagar', { motivo }, by); }
  on(by: string) { return this.call('POST', '/encender', {}, by); }
}
