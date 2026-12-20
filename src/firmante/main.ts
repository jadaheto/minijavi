/**
 * FIRMANTE (X3b, aprobada por Javier el 2026-12-18): el ÚNICO proceso que tiene la llave de la billetera del bot.
 * Servicio aparte del avatar (su propio contenedor en Easypanel, solo red interna). El avatar le pide cosas por HTTP con
 * un token compartido; el firmante aplica sus propios topes (rules.ts) y nunca devuelve la llave.
 *
 * Qué hace: estado (dirección y saldos), comprar un token con SOL por un monto en USD, vender TODO un token que él mismo
 * compró, retirar SOL SOLO a la dirección fija FIRMANTE_RETIRO_A (la de depósito de Javier en Binance), apagar y encender.
 * Jupiter Swap V2 (leído el 2026-12-18 en developers.jup.ag): GET /order con `taker` → transacción en base64 → firmar con
 * @solana/kit (`partiallySignTransaction`, como su ejemplo) → POST /execute (Jupiter la envía y la confirma).
 * El retiro sí va por el RPC de Solana (SOLANA_RPC_URL).
 */
import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  address, appendTransactionMessageInstruction, createKeyPairSignerFromBytes, createSolanaRpc, createTransactionMessage, getBase64EncodedWireTransaction,
  getTransactionDecoder, getTransactionEncoder, lamports, partiallySignTransaction, pipe, setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners, getSignatureFromTransaction,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import { loadOrCreate } from './keystore';
import { Limits, State, buyRefusal, dayKey, emptyState, log, maybeUnlock, noteBuy, noteSell, withdrawable } from './rules';

const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const JUP = 'https://api.jup.ag/swap/v2';
const env = (k: string, d = '') => (process.env[k] ?? d).trim();
const num = (k: string, d: number) => { const v = Number(env(k)); return Number.isFinite(v) && env(k) !== '' ? v : d; };
const isAddr = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

export interface FirmanteConfig { dir: string; pass: string; token: string; port: number; rpcUrl: string; jupKey: string; withdrawTo: string; unlock: string; tz: string; limits: Limits; /** Permiso explícito para crear una billetera nueva si no hay llave (FIRMANTE_CREAR=1). */ create?: boolean }
export function readConfig(): FirmanteConfig {
  const c: FirmanteConfig = {
    dir: env('FIRMANTE_DATOS', '/data'), pass: env('FIRMANTE_CLAVE'), token: env('FIRMANTE_TOKEN'), port: num('PORT', 4100),
    rpcUrl: env('SOLANA_RPC_URL', 'https://api.mainnet-beta.solana.com'), jupKey: env('JUPITER_API_KEY'), withdrawTo: env('FIRMANTE_RETIRO_A'),
    create: env('FIRMANTE_CREAR') === '1', unlock: env('FIRMANTE_DESBLOQUEO'), tz: env('TIMEZONE', 'America/Bogota'),
    limits: { perTrade: num('FIRMANTE_MAX_OPERACION', 10), dayLoss: num('FIRMANTE_PERDIDA_DIA', 20), totalLoss: num('FIRMANTE_PERDIDA_TOTAL', 50), maxOpen: num('FIRMANTE_MAX_ABIERTAS', 3), maxImpactPct: num('FIRMANTE_IMPACTO_MAX', 3), reserveSol: num('FIRMANTE_RESERVA_SOL', 0.01) },
  };
  if (c.token.length < 32) throw new Error('FIRMANTE_TOKEN debe tener al menos 32 caracteres');
  if (c.withdrawTo && !isAddr(c.withdrawTo)) throw new Error('FIRMANTE_RETIRO_A no es una dirección de Solana');
  return c;
}

type Fetch = typeof fetch;
export class Firmante {
  private state: State = emptyState();
  private signer!: Awaited<ReturnType<typeof createKeyPairSignerFromBytes>>;
  private busy: Promise<unknown> = Promise.resolve();
  private rpc: ReturnType<typeof createSolanaRpc>;
  readonly file: string;
  constructor(readonly c: FirmanteConfig, private readonly f: Fetch = fetch, private readonly now = () => new Date()) {
    this.rpc = createSolanaRpc(c.rpcUrl);
    this.file = resolve(c.dir, 'estado.json');
  }
  get address() { return String(this.signer.address); }

  async init(): Promise<{ created: boolean }> {
    // Sin llave NO se crea otra en silencio: un volumen mal montado dejaría una billetera vacía y la anterior sin llave
    // (pasó el 2026-12-20). Crear una nueva exige FIRMANTE_CREAR=1, puesto a propósito.
    if (!existsSync(resolve(this.c.dir, 'llave.cifrada')) && !this.c.create)
      throw new Error(`no hay llave en ${this.c.dir}. Si es la primera vez, pon FIRMANTE_CREAR=1 para crear la billetera y quítala después. Si ya había una billetera, NO la crees: falta montar el volumen en ${this.c.dir} (la llave anterior no está aquí).`);
    const { secret, created } = loadOrCreate(resolve(this.c.dir, 'llave.cifrada'), this.c.pass);
    this.signer = await createKeyPairSignerFromBytes(new Uint8Array(secret));
    secret.fill(0);
    if (existsSync(this.file)) { try { this.state = { ...emptyState(), ...JSON.parse(readFileSync(this.file, 'utf8')) }; } catch { throw new Error('estado.json dañado: revísalo a mano antes de arrancar'); } }
    if (maybeUnlock(this.state, this.c.unlock, this.now())) this.save();
    return { created };
  }
  private save() { const tmp = `${this.file}.tmp`; writeFileSync(tmp, JSON.stringify(this.state, null, 1), { mode: 0o600 }); renameSync(tmp, this.file); }
  /** Una operación a la vez: dos compras simultáneas no pueden saltarse los topes. */
  private serial<T>(fn: () => Promise<T>): Promise<T> { const run = this.busy.then(fn, fn); this.busy = run.catch(() => undefined); return run; }

  // ---- Jupiter ----
  private async order(input: string, output: string, amount: string, taker?: string): Promise<any> {
    const qs = new URLSearchParams({ inputMint: input, outputMint: output, amount, ...(taker ? { taker } : {}) });
    const r = await this.f(`${JUP}/order?${qs}`, { headers: this.c.jupKey ? { 'x-api-key': this.c.jupKey } : {}, signal: AbortSignal.timeout(15_000) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Jupiter /order respondió ${r.status}${j?.error ? `: ${String(j.error).slice(0, 160)}` : ''}`);
    return j;
  }
  private async execute(order: any): Promise<any> {
    if (!order?.transaction) throw new Error(`Jupiter no armó la transacción${order?.errorMessage ? `: ${String(order.errorMessage).slice(0, 160)}` : ''}`);
    const tx = getTransactionDecoder().decode(Buffer.from(order.transaction, 'base64'));
    const signed = await partiallySignTransaction([this.signer.keyPair], tx);
    const body = { signedTransaction: Buffer.from(getTransactionEncoder().encode(signed)).toString('base64'), requestId: order.requestId };
    const r = await this.f(`${JUP}/execute`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(this.c.jupKey ? { 'x-api-key': this.c.jupKey } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
    const j: any = await r.json().catch(() => ({}));
    if (j?.status !== 'Success') throw new Error(`no se ejecutó (código ${j?.code ?? r.status}${j?.error ? `: ${String(j.error).slice(0, 160)}` : ''})${j?.signature ? ` firma ${j.signature}` : ''}`);
    return j;
  }
  /** Precio del SOL en USD (cotización de 1 SOL a USDC). */
  /** Precio del SOL en USD, con memoria de 15 s (solo sirve para convertir montos; no decide nada). */
  private solPx = { at: 0, v: 0 };
  private async solUsd(): Promise<number> { if (Date.now() - this.solPx.at < 15_000 && this.solPx.v > 0) return this.solPx.v; const v = await this.solUsdNow(); this.solPx = { at: Date.now(), v }; return v; }
  private async solUsdNow(): Promise<number> { const o = await this.order(SOL, USDC, '1000000000'); const v = Number(o.outAmount) / 1e6; if (!(v > 0)) throw new Error('sin precio del SOL'); return v; }

  // ---- Solana RPC ----
  private async solBalance(fresh = false): Promise<bigint> { return BigInt((await this.rpc.getBalance(address(this.address), fresh ? { commitment: 'confirmed' } : undefined).send()).value); }
  /**
   * Cuánto SOL cambió de verdad la billetera con una operación (incluye comisiones de la red y de Jupiter, que los
   * montos de la orden no traen). Espera a que el saldo se mueva (hasta ~2,5 s) y solo acepta un cambio dentro de lo
   * razonable [min, max] (un depósito que llegue justo entonces no debe torcer la cuenta); si no, undefined y se usa
   * el monto de la orden, como antes. No retrasa la operación: corre cuando ya se ejecutó.
   */
  settleMs = 350;
  private async moved(before: bigint, sign: 1n | -1n, min: bigint, max: bigint): Promise<bigint | undefined> {
    for (let i = 0; i < 7; i++) {
      await new Promise((r) => setTimeout(r, this.settleMs));
      let now: bigint; try { now = await this.solBalance(true); } catch { continue; }
      const d = (now - before) * sign;
      if (d === 0n) continue;
      return d >= min && d <= max ? d : undefined;
    }
    return undefined;
  }
  private async tokenBalance(mint: string): Promise<string> {
    const r: any = await this.rpc.getTokenAccountsByOwner(address(this.address), { mint: address(mint) }, { encoding: 'jsonParsed' }).send();
    return (r.value ?? []).reduce((t: bigint, a: any) => t + BigInt(a.account?.data?.parsed?.info?.tokenAmount?.amount ?? '0'), 0n).toString();
  }

  // ---- Lo que puede pedir el avatar ----
  async status() {
    let sol: number | null = null, error = '';
    try { sol = Number(await this.solBalance()) / 1e9; } catch (e) { error = `saldo: ${(e as Error).message.slice(0, 120)}`; }
    const d = this.state.days[dayKey(this.now(), this.c.tz)] ?? { net: 0, spent: 0, buys: 0 };
    return { address: this.address, sol, error, off: this.state.off, offReason: this.state.offReason, locked: this.state.locked, net: this.state.net, today: d, limits: this.c.limits,
      withdrawTo: this.c.withdrawTo, positions: this.state.positions, ops: this.state.ops.slice(0, 40) };
  }

  buy(mint: string, usd: number, name = '', by = 'avatar') {
    return this.serial(async () => {
      const now = this.now();
      if (!isAddr(mint) || mint === SOL || mint === USDC) throw new Error('token inválido');
      const no = buyRefusal(this.state, mint, usd, this.c.limits, now, this.c.tz);
      if (no) { log(this.state, { at: now.toISOString(), kind: 'rechazo', mint, usd, ok: false, note: no, by }); this.save(); throw new Error(no); }
      const t0 = Date.now();
      const [price, bal] = await Promise.all([this.solUsd(), this.solBalance()]); // en paralelo: cada consulta en serie es tiempo con el precio moviéndose
      const lam = BigInt(Math.round((usd / price) * 1e9)), keep = BigInt(Math.round(this.c.limits.reserveSol * 1e9)), t1 = Date.now();
      if (bal < lam + keep) throw new Error(`saldo insuficiente: hay ${(Number(bal) / 1e9).toFixed(4)} SOL y hacen falta ${(Number(lam + keep) / 1e9).toFixed(4)} con la reserva`);
      const o = await this.order(SOL, mint, lam.toString(), this.address), t2 = Date.now();
      const impact = Math.abs(Number(o.priceImpact ?? 0));
      if (impact > this.c.limits.maxImpactPct) { const note = `la compra movería el precio ${impact.toFixed(1)} % (máximo ${this.c.limits.maxImpactPct} %)`; log(this.state, { at: now.toISOString(), kind: 'rechazo', mint, usd, ok: false, note, by }); this.save(); throw new Error(note); }
      const x = await this.execute(o);
      const raw = String(x.totalOutputAmount ?? x.outputAmountResult ?? o.outAmount);
      const t3 = Date.now(), order = BigInt(String(x.totalInputAmount ?? lam));
      // Costo REAL: lo que bajó el saldo (orden + comisiones). Aceptado entre el monto de la orden y ese monto + 50 % + 0,01 SOL.
      const spent = await this.moved(bal, -1n, order, order + order / 2n + 10_000_000n);
      const cost = (Number(spent ?? order) / 1e9) * price, fees = spent !== undefined ? (Number(spent - order) / 1e9) * price : undefined;
      noteBuy(this.state, mint, name, raw, cost, String(x.signature ?? ''), now, this.c.tz);
      this.save();
      return { ok: true, signature: x.signature, raw, costUsd: Math.round(cost * 100) / 100, feesUsd: fees === undefined ? undefined : Math.round(fees * 1000) / 1000, measured: spent !== undefined, ms: { datos: t1 - t0, orden: t2 - t1, ejecutar: t3 - t2, total: t3 - t0 } };
    });
  }

  sell(mint: string, by = 'avatar') {
    return this.serial(async () => {
      const now = this.now(), p = this.state.positions[mint];
      if (!p) throw new Error('el bot no tiene una posición en ese token (solo vende lo que compró)');
      const t0 = Date.now();
      const [bal, price, solBefore] = await Promise.all([this.tokenBalance(mint), this.solUsd(), this.solBalance().catch(() => undefined)]);
      const have = BigInt(bal), want = BigInt(p.raw), amount = have < want ? have : want, t1 = Date.now();
      if (amount <= 0n) { delete this.state.positions[mint]; log(this.state, { at: now.toISOString(), kind: 'venta', mint, usd: 0, pnl: -p.costUsd, ok: false, note: 'la billetera ya no tiene ese token', by }); this.save(); throw new Error('la billetera ya no tiene ese token'); }
      const o = await this.order(mint, SOL, amount.toString(), this.address), t2 = Date.now();
      const x = await this.execute(o);
      const t3 = Date.now(), out = BigInt(String(x.totalOutputAmount ?? o.outAmount));
      // Lo que de verdad ENTRÓ a la billetera (venta menos comisiones). Aceptado entre la mitad de la orden y la orden + 0,01 SOL (cierre de la cuenta del token).
      const got = solBefore === undefined ? undefined : await this.moved(solBefore, 1n, out / 2n, out + 10_000_000n);
      const received = (Number(got ?? out) / 1e9) * price, fees = got !== undefined ? (Number(out - got) / 1e9) * price : undefined;
      const pnl = noteSell(this.state, mint, received, String(x.signature ?? ''), this.c.limits, now, this.c.tz);
      this.save();
      return { ok: true, signature: x.signature, receivedUsd: Math.round(received * 100) / 100, pnl, locked: this.state.locked, feesUsd: fees === undefined ? undefined : Math.round(fees * 1000) / 1000, measured: got !== undefined, ms: { datos: t1 - t0, orden: t2 - t1, ejecutar: t3 - t2, total: t3 - t0 } };
    });
  }

  /** Retiro de SOL SOLO a FIRMANTE_RETIRO_A. `sol` vacío = todo lo que se puede (deja la reserva). */
  withdraw(sol?: number, by = 'avatar') {
    return this.serial(async () => {
      const now = this.now();
      if (!this.c.withdrawTo) throw new Error('no hay dirección de retiro configurada (FIRMANTE_RETIRO_A)');
      const max = withdrawable(await this.solBalance(), this.c.limits.reserveSol);
      const amount = sol === undefined ? max : BigInt(Math.round(sol * 1e9));
      if (amount <= 0n || amount > max) throw new Error(`se pueden retirar hasta ${(Number(max) / 1e9).toFixed(4)} SOL (queda la reserva para comisiones)`);
      const { value: bh } = await this.rpc.getLatestBlockhash().send();
      const msg = pipe(createTransactionMessage({ version: 0 }), (m) => setTransactionMessageFeePayerSigner(this.signer, m), (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
        (m) => appendTransactionMessageInstruction(getTransferSolInstruction({ source: this.signer, destination: address(this.c.withdrawTo), amount: lamports(amount) }), m));
      const signed = await signTransactionMessageWithSigners(msg);
      const sig = getSignatureFromTransaction(signed);
      await this.rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64' }).send();
      let ok = false;
      for (let i = 0; i < 30 && !ok; i++) { await new Promise((r) => setTimeout(r, 2000)); const s: any = await this.rpc.getSignatureStatuses([sig]).send(); const st = s.value?.[0]; if (st?.err) throw new Error(`el retiro falló en la red: ${JSON.stringify(st.err).slice(0, 120)}`); ok = st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized'; }
      log(this.state, { at: now.toISOString(), kind: 'retiro', usd: undefined, ok, sig: String(sig), note: `${(Number(amount) / 1e9).toFixed(4)} SOL a ${this.c.withdrawTo.slice(0, 6)}…`, by }); this.save();
      return { ok, signature: String(sig), sol: Number(amount) / 1e9, to: this.c.withdrawTo };
    });
  }

  setOff(off: boolean, reason = '', by = 'avatar') {
    if (!off && this.state.locked) throw new Error('está bloqueado por pérdida total: solo se desbloquea con FIRMANTE_DESBLOQUEO en el firmante');
    this.state.off = off; this.state.offReason = off ? reason.slice(0, 120) : '';
    log(this.state, { at: this.now().toISOString(), kind: off ? 'apagado' : 'encendido', ok: true, note: reason.slice(0, 120), by }); this.save();
    return { ok: true, off };
  }
}

// ---- HTTP: solo con el token compartido. Nunca devuelve la llave. ----
const read = (req: IncomingMessage) => new Promise<any>((res, rej) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 10_000) { rej(new Error('cuerpo muy grande')); req.destroy(); } }); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch { rej(new Error('JSON inválido')); } }); });
const send = (res: ServerResponse, code: number, body: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
export function handler(fm: Firmante) {
  const tok = Buffer.from(fm.c.token);
  const authed = (req: IncomingMessage) => { const h = Buffer.from(String(req.headers['x-firmante-token'] ?? '')); return h.length === tok.length && timingSafeEqual(h, tok); };
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (req.url === '/salud') return send(res, 200, { ok: true });
      if (!authed(req)) return send(res, 401, { error: 'no autorizado' });
      const by = String(req.headers['x-firmante-quien'] ?? 'avatar').slice(0, 20);
      if (req.method === 'GET' && req.url === '/estado') return send(res, 200, await fm.status());
      if (req.method !== 'POST') return send(res, 404, { error: 'no existe' });
      const b = await read(req);
      if (req.url === '/comprar') return send(res, 200, await fm.buy(String(b.mint ?? ''), Number(b.usd), String(b.name ?? ''), by));
      if (req.url === '/vender') return send(res, 200, await fm.sell(String(b.mint ?? ''), by));
      if (req.url === '/retirar') return send(res, 200, await fm.withdraw(b.sol === undefined || b.sol === null || b.sol === '' ? undefined : Number(b.sol), by));
      if (req.url === '/apagar') return send(res, 200, fm.setOff(true, String(b.motivo ?? ''), by));
      if (req.url === '/encender') return send(res, 200, fm.setOff(false, '', by));
      return send(res, 404, { error: 'no existe' });
    } catch (e) { return send(res, 409, { error: (e as Error).message.slice(0, 300) }); }
  };
}

if (require.main === module) {
  (async () => {
    const c = readConfig(), fm = new Firmante(c);
    const { created } = await fm.init();
    createServer(handler(fm)).listen(c.port, () => console.log(`firmante escuchando en ${c.port}; billetera ${fm.address}${created ? ' (NUEVA)' : ''}; retiro a ${c.withdrawTo || '(sin configurar)'}`));
  })().catch((e) => { console.error(`firmante no arrancó: ${(e as Error).message}`); process.exit(1); });
}
