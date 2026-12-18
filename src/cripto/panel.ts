/**
 * Panel del modo cripto (fase 4): lo que la página dibuja mientras corre el comité y al terminar. Todo lo que viene del
 * token (nombre, símbolo, motivos) se limpia aquí; la página además lo pone con textContent.
 */
import type { Ballot, Evidence } from './committee';
import type { Verdict } from './decide';
import type { Candle } from './gecko.client';

export type Stage = 'datos' | 'votando' | 'listo';
export interface CriptoPanel {
  kind: 'cripto'; title: string; scene: 'mercado'; stage: Stage; mint: string;
  token?: { name: string; symbol: string; image?: string; price?: number; liquidity?: number; mcap?: number; change24?: number; age?: string; dex?: string };
  risk?: { label: string; value: string; tone: 'ok' | 'warn' | 'bad' | 'info' }[];
  members: { voter: string; label: string; state: 'esperando' | 'voto' | 'abstencion'; light?: string; confidence?: number; reasons?: string[]; note?: string }[];
  verdict?: { light: string; by: string; reason: string; review: boolean; jev?: string };
  candles?: Record<'1h' | '24h' | '7d', [number, number, number, number, number, number][]>;
  note: string;
}

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const age = (h?: number) => (h === undefined ? undefined : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} días`);

/** Panel de riesgo: cada dato con su color (lo decide el código, con los mismos umbrales que se le explican al comité). */
export function riskRows(e: Evidence): CriptoPanel['risk'] {
  const g = e.gecko; if (!g) return [{ label: 'Datos de mercado', value: 'GeckoTerminal no conoce este token', tone: 'warn' }];
  const pct = (n?: number) => (n === undefined ? 'sin dato' : `${Math.round(n * 10) / 10} %`);
  const yes = (b?: boolean) => (b === undefined ? 'sin dato' : b ? 'activa' : 'revocada');
  return [
    { label: 'Autoridad de emisión', value: yes(g.mintAuthority), tone: g.mintAuthority === undefined ? 'info' : g.mintAuthority ? 'bad' : 'ok' },
    { label: 'Autoridad de congelar', value: yes(g.freezeAuthority), tone: g.freezeAuthority === undefined ? 'info' : g.freezeAuthority ? 'bad' : 'ok' },
    { label: 'Top 10 holders', value: pct(g.top10), tone: g.top10 === undefined ? 'info' : g.top10 >= 60 ? 'bad' : g.top10 >= 30 ? 'warn' : 'ok' },
    { label: 'Liquidez', value: g.liquidityUsd === undefined ? 'sin dato' : `${Math.round(g.liquidityUsd).toLocaleString('es-CO')} USD`, tone: g.liquidityUsd === undefined ? 'info' : g.liquidityUsd < 10_000 ? 'bad' : g.liquidityUsd < 100_000 ? 'warn' : 'ok' },
    { label: 'Cambio 24 h', value: pct(g.change.h24), tone: g.change.h24 === undefined ? 'info' : g.change.h24 <= -50 ? 'bad' : g.change.h24 <= -20 ? 'warn' : 'ok' },
    { label: 'Edad del pool', value: age(g.ageHours) ?? 'sin dato', tone: g.ageHours === undefined ? 'info' : g.ageHours < 24 ? 'warn' : 'ok' },
    { label: 'El creador tiene', value: pct(g.developerHolding), tone: g.developerHolding === undefined ? 'info' : g.developerHolding >= 20 ? 'bad' : g.developerHolding >= 5 ? 'warn' : 'ok' },
  ];
}

export function buildPanel(o: { mint: string; stage: Stage; evidence?: Evidence; members: { voter: string; label: string }[]; ballots?: Ballot[]; verdict?: Verdict; candles?: Partial<Record<'1h' | '24h' | '7d', Candle[]>> }): CriptoPanel {
  const g = o.evidence?.gecko;
  const by = new Map((o.ballots ?? []).map((b) => [b.voter, b]));
  const pack = (list?: Candle[]) => (list ?? []).slice(-200).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v] as [number, number, number, number, number, number]);
  return {
    kind: 'cripto', scene: 'mercado', stage: o.stage, mint: o.mint,
    title: g ? `Riesgo de rug · ${clean(g.name, 40)}` : 'Riesgo de rug',
    token: g ? { name: clean(g.name, 40), symbol: clean(g.symbol, 16), image: g.image && /^https:\/\/[\w.-]+\//.test(g.image) ? g.image.slice(0, 400) : undefined, price: g.priceUsd, liquidity: g.liquidityUsd, mcap: g.marketCapUsd, change24: g.change.h24, age: age(g.ageHours), dex: g.dex ? clean(g.dex, 30) : undefined } : undefined,
    risk: o.evidence ? riskRows(o.evidence) : undefined,
    members: o.members.map((m) => { const b = by.get(m.voter as Ballot['voter']);
      if (!b) return { voter: m.voter, label: clean(m.label, 50), state: 'esperando' as const };
      return b.vote ? { voter: m.voter, label: clean(b.label, 50), state: 'voto' as const, light: b.vote.light, confidence: b.vote.confidence, reasons: b.vote.reasons.map((r) => clean(r, 200)) }
        : { voter: m.voter, label: clean(b.label, 50), state: 'abstencion' as const, note: clean(b.abstain, 160) }; }),
    verdict: o.verdict ? { light: o.verdict.light, by: o.verdict.by, reason: clean(o.verdict.reason, 200), review: o.verdict.review, jev: o.verdict.jev ? `${o.verdict.jev.light} (${o.verdict.jev.confidence ?? '–'})${o.verdict.jev.used ? '' : ', no se usó'}` : undefined } : undefined,
    candles: o.candles ? { '1h': pack(o.candles['1h']), '24h': pack(o.candles['24h']), '7d': pack(o.candles['7d']) } : undefined,
    note: 'Señal de riesgo de rug, no una recomendación de compra.',
  };
}
