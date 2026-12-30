import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '../config/config.service';
import { DeepSeekService } from '../llm/deepseek.service';
import { CapableModelService } from '../llm/capable.service';
import { UsageService } from '../usage/usage.service';
import { ToolsService, isChat } from '../tools/tools.service';
import { DecisionsService } from '../decisions/decisions.service';
import { QUESTIONS } from '../decisions/questions';
import { DbService } from '../db/db.service';
import { BY_TEXT, Verdict, decideLight, floorHit } from './decide';
import { asData } from '../tools/data';
import { askReader } from '../workshop/reviewer';
import { hookArgs } from '../workshop/hooks';
import { MODELS } from '../workshop/workshop.service';
import { assertNoKeys } from './guard';
import { DeskGateway, GatewayResult } from './gateway.client';
import { Candle, Gecko, TokenSnapshot } from './gecko.client';
import { CriptoPanel, buildPanel } from './panel';
import { OutcomeRow, outcome, paperPnl, ranking } from './paper';
import { cleanMint } from './solana';
import { AlertsService } from '../ops/alerts.service';
import { NoticeInput, emitNotice } from '../notices/bus';
import { emitPaperPanel } from './paper-bus';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { colorLine, ContraRow, fromPrice, planFor, ShadowRow, shadowLists, simulate } from './shadow';
import { ExitRules, judge, loadStrategies, Verdict as TrialVerdict } from './strategies';
import { balanceOf, canRaise, dropReason, LadderOp, LadderOrder, ladderOrder, LadderState, Level, LEVELS, nextLevel, prevLevel, raisesRisk } from './ladder';
import { StopWord, stopWord } from './stop-words';
import { CEIL, fuse, FuseResult, FuseTrade, LIMIT_KEYS, LimitKey } from './fuse';
import { DEFAULT_STRATEGY, LimitsState, LimitsStore } from './limits.store';
import { Jupiter } from './jupiter.client';
import { FirmanteClient } from './firmante.client';
import * as QRCode from 'qrcode';
import { EXIT_TEXT, ExitReason, PaperStats, PoolLite, RETRY_MAX, exitFor, missingData, seenSet, paperStats, prefilter, readPools, tokenFilter, watchAlerts } from './listen';
import { Ballot, EVIDENCE_TOOLS, Evidence, VoterId, ballotsText, buildEvidence, parseVote, tally, votePrompt } from './committee';

export interface Analysis { id: string; mint: string; at: string; seconds: number; evidence: Evidence; ballots: Ballot[]; verdict: Verdict; text: string; row?: number; candles: Partial<Record<'1h' | '24h' | '7d', Candle[]>> }

/**
 * Modo cripto (PumpGrok). Solo dueño, solo lectura, nunca firma ni envía transacciones.
 * Si CRIPTO_ENABLED está encendido y hay variables con nombre de llave, el servidor no arranca (guard.ts).
 * Fase 2: el comité (`analyze`). Fase 3: la decisión con reglas (decide.ts), Jev y la bitácora (tabla cripto_analyses).
 */
export interface Trial { strategy: string; version: number; hash: string; exit: ExitRules; status: 'papel' | 'retirada' | 'conflicto'; startedAt: string; note: string; conflict: boolean; ladder: LadderState }
export const LIMIT_LABEL: Record<LimitKey | 'horario', string> = { bank_usd: 'banco', ticket_pct: 'ticket', max_abiertas: 'máximo de abiertas', stop_diario_pct: 'pérdida máxima del día', stop_semanal_pct: 'pérdida máxima de 7 días', perdidas_seguidas: 'pérdidas seguidas', tope_costos_pct: 'costo máximo de entrar y salir', tope_pool_pct: 'máximo del pool', horario: 'horario' };
const fmtLimit = (k: LimitKey | 'horario', v: number | string) => (k === 'horario' ? String(v) : k === 'bank_usd' ? `${v} USD` : k === 'max_abiertas' || k === 'perdidas_seguidas' ? String(v) : `${v} %`);

/** La escalera solo ACHICA el ticket (25, 50 o 100 %): nunca lo agranda. */
const scaled = <T extends { ticket_pct: number }>(L: T | undefined, scale?: number): T | undefined => (L && typeof scale === 'number' && scale > 0 && scale < 1 ? { ...L, ticket_pct: L.ticket_pct * scale } : L);

@Injectable()
export class CriptoService implements OnModuleInit {
  private readonly log = new Logger('Cripto');
  readonly gateway: DeskGateway;
  readonly gecko: Gecko;
  readonly jupiter: Jupiter;
  readonly firmante: FirmanteClient;
  private recent: Analysis[] = [];
  private running = new Map<string, Promise<Analysis>>();
  /** Quién mira cada análisis en curso (la pantalla de la conversación que lo pidió): recibe el panel en cada paso. */
  private watchers = new Map<string, Set<(p: CriptoPanel) => void>>();
  private day = { key: '', n: 0 };
  private autoDay = { key: '', n: 0 };
  private listenTimer?: NodeJS.Timeout; private fastTimer?: NodeJS.Timeout;
  constructor(private readonly cfg: ConfigService, @Optional() private readonly deepseek?: DeepSeekService, @Optional() private readonly capable?: CapableModelService,
    @Optional() private readonly usage?: UsageService, @Optional() private readonly tools?: ToolsService,
    @Optional() private readonly decisions?: DecisionsService, @Optional() private readonly db?: DbService, @Optional() private readonly alerts?: AlertsService) {
    assertNoKeys(cfg.cripto);
    this.gateway = new DeskGateway(cfg.deskGatewayUrl, cfg.deskGatewayTokens);
    this.gecko = new Gecko(cfg.geckoMinute);
    this.jupiter = new Jupiter(cfg.jupiterKey);
    this.firmante = new FirmanteClient(cfg.firmanteUrl, cfg.firmanteToken);
    const meta = async (key: string) => (await this.db?.query<{ value: string }>('SELECT value FROM meta WHERE key = $1', [key]))?.[0]?.value ?? '';
    this.limits = new LimitsStore(cfg.dataDir, cfg.timezone, { get: () => meta(`cripto_limits_dia:${cfg.businessId}`), set: async (day) => { await this.db?.query('INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [`cripto_limits_dia:${cfg.businessId}`, day]); } });
    if (cfg.cripto) this.log.log(`modo cripto encendido; gateway ${this.gateway.configured ? `con ${Object.keys(cfg.deskGatewayTokens).join(', ')}` : 'SIN configurar (solo GeckoTerminal)'}; comité: ${this.voters().map((v) => v.label).join(', ') || 'ninguno'}`);
  }
  get enabled() { return this.cfg.cripto; }
  readonly limits: LimitsStore; private fuseAlerted = ''; private limitsReady?: Promise<void>;
  /** La primera vez deja limits.json con los valores de partida; después nunca lo vuelve a crear. */
  private ready() { return (this.limitsReady ??= this.limits.init().catch((e) => this.log.warn(`fusible: ${(e as Error).message}`))); }

  // ---- Palabras de parada: pausa, cierra todo y KILL. Primero se actúa, luego se habla. ----
  /** El archivo KILL lo crea el servidor al oír «kill». NADA en este código lo borra: solo Javier, a mano en el servidor. */
  get killFile() { return join(this.cfg.dataDir || 'data', 'cripto', 'KILL'); }
  get killed() { try { return existsSync(this.killFile); } catch { return true; } }
  private async stopPaused(): Promise<boolean> { if (!this.db) return false; try { return (await this.db.query<{ value: string }>('SELECT value FROM meta WHERE key = $1', [`cripto_pausa:${this.cfg.businessId}`]))[0]?.value === '1'; } catch { return true; } }
  private async setStop(on: boolean) { await this.db?.query('INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [`cripto_pausa:${this.cfg.businessId}`, on ? '1' : '0']); }
  async stopState() { return { paused: await this.stopPaused(), kill: this.killed }; }
  /** «Cierra todo»: cada posición abierta (también las de Javier y las que esperaban en la bandeja de cierre) se cierra ya, al precio público. No consulta el fusible ni los límites. */
  async closeAll(): Promise<{ closed: number; failed: number; net: number }> {
    if (!this.db) return { closed: 0, failed: 0, net: 0 };
    const rows = await this.db.query<{ id: number; mint: string; usd: number; price_in: number | null; is_real: number; name: string }>("SELECT id, mint, usd, price_in, is_real, name FROM cripto_paper WHERE business = $1 AND status IN ('abierta', 'cierre_pendiente') ORDER BY id", [this.cfg.businessId]);
    let closed = 0, failed = 0, net = 0;
    for (const p of rows) {
      let price: number | undefined; try { price = (await this.gecko.snapshot(p.mint))?.priceUsd; } catch { /* abajo */ }
      if (!price) { failed++; await this.db.query("UPDATE cripto_paper SET status = 'cierre_pendiente' WHERE id = $1 AND status = 'abierta'", [p.id]).catch(() => undefined); continue; }
      const now = new Date().toISOString();
      const r = await this.db.query("UPDATE cripto_paper SET status = 'cerrada', price_out = $1, at_out = $2, decided_at = $3, exit_reason = 'parada' WHERE id = $4 AND status IN ('abierta', 'cierre_pendiente') RETURNING id", [price, now, now, p.id]);
      if (!r.length) continue;
      closed++; this.misses.delete(p.id);
      if (p.is_real) void this.alerts?.send(`🎟️ CIERRA A MANO el ticket real de ${p.name || p.mint.slice(0, 6)} (papel #${p.id}): se pidió cerrar todo. minijavi no ejecuta nada.`); net += paperPnl(Number(p.usd), p.price_in, price)?.pnl ?? 0;
      await this.quoteOut(p.id).catch(() => undefined);
    }
    return { closed, failed, net: Math.round(net * 100) / 100 };
  }
  /** Una palabra de parada. `local` = la página en modo dueño; por Telegram o WhatsApp no vale lo que aumenta el riesgo. */
  async stopOrder(word: StopWord, ctx: { local: boolean }): Promise<{ text: string; panel?: Record<string, unknown> }> {
    const panel = async () => (await this.paperPanel().catch(() => undefined)) as unknown as Record<string, unknown> | undefined;
    if (word === 'sigue') {
      if (!ctx.local) return { text: 'Eso no lo hago por aquí: quitar la pausa de cripto solo se pide en la página, en modo dueño. La pausa sigue puesta.' };
      if (this.killed) return { text: 'No puedo: KILL está activo. Solo tú lo quitas, borrando el archivo KILL en el servidor. No hay posiciones nuevas.' };
      if (!(await this.stopPaused())) return { text: 'Cripto no estaba en pausa.' };
      await this.setStop(false); this.usage?.add('cripto_parada');
      return { text: 'Listo, quité la pausa de cripto: vuelven las posiciones nuevas en papel, con los límites del fusible.' };
    }
    if (word === 'pausa') { await this.setStop(true); this.usage?.add('cripto_parada'); return { text: 'Cripto en pausa: no se abre ninguna posición nueva. Las salidas siguen funcionando.' }; }
    // «cierra todo» y «kill»: primero la pausa (y el archivo), luego los cierres.
    let killNote = '';
    if (word === 'kill') { try { mkdirSync(join(this.cfg.dataDir || 'data', 'cripto'), { recursive: true }); if (!existsSync(this.killFile)) writeFileSync(this.killFile, `${new Date().toISOString()}\n`, { mode: 0o600 }); } catch (e) { killNote = ` Ojo: no pude dejar el archivo KILL (${(e as Error).message.slice(0, 60)}); queda la pausa.`; } }
    await this.setStop(true); this.usage?.add('cripto_parada');
    const r = await this.closeAll();
    const what = r.closed ? `cerré ${r.closed} ${r.closed === 1 ? 'posición' : 'posiciones'} en papel (${r.net >= 0 ? 'más' : 'menos'} ${String(Math.abs(r.net)).replace('.', ',')} dólares en total)` : 'no había posiciones abiertas';
    const miss = r.failed ? ` ${r.failed} no se ${r.failed === 1 ? 'pudo' : 'pudieron'} cerrar porque no hubo precio: ${r.failed === 1 ? 'quedó' : 'quedaron'} en la bandeja de cierre.` : '';
    void this.alerts?.send(`🛑 Cripto: ${word === 'kill' ? 'KILL' : '«cierra todo»'}. ${what}.${miss}${killNote}`);
    return { text: word === 'kill' ? `KILL activo: ${what} y no se abre nada más.${miss}${killNote} Solo tú lo quitas, borrando el archivo KILL en el servidor.` : `Hecho: ${what} y cripto quedó en pausa.${miss}`, panel: await panel() };
  }

  // ---- Estrategias versionadas: cada versión vista queda en `trials` con la huella de sus números y nunca cambia ----
  private trialCache?: { at: number; list: Trial[]; errors: string[] };
  private trialAlerted = '';
  private get strategiesDir() { return (this.cfg as { criptoStrategiesDir?: string }).criptoStrategiesDir || join(__dirname, '..', '..', 'strategies'); }
  /** Lo que dicen los archivos, cruzado con lo ya anotado. Una versión cuyos números cambiaron queda en conflicto y no abre nada. */
  async trials(force = false): Promise<{ list: Trial[]; errors: string[] }> {
    if (!force && this.trialCache && Date.now() - this.trialCache.at < 60_000) return this.trialCache;
    const { strategies, errors } = loadStrategies(this.strategiesDir), list: Trial[] = [], now = new Date().toISOString();
    const rows = this.db ? await this.db.query<{ id: number; strategy: string; version: number; hash: string; numbers: string; started_at: string; status: string; note: string; mode: string; level: number; level_since: string; real_since: string; best_balance: number | null }>('SELECT id, strategy, version, hash, numbers, started_at, status, note, mode, level, level_since, real_since, best_balance FROM trials WHERE business = $1 ORDER BY strategy, version', [this.cfg.businessId]) : [];
    const seen = new Set<number>(), PAPER: LadderState = { mode: 'papel', level: 0, levelSince: '', realSince: '', best: 0 };
    const lad = (r: { mode: string; level: number; level_since: string; real_since: string; best_balance: number | null }): LadderState => (r.mode === 'real' && (LEVELS as readonly number[]).includes(Number(r.level)) ? { mode: 'real', level: Number(r.level) as Level, levelSince: r.level_since, realSince: r.real_since, best: Number(r.best_balance ?? 0) } : PAPER);
    for (const st of strategies) for (const v of st.versions) {
      const row = rows.find((r) => r.strategy === st.name && Number(r.version) === v.version);
      if (!row) {
        if (this.db) await this.db.query("INSERT INTO trials (business, strategy, version, hash, numbers, started_at, status, note) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [this.cfg.businessId, st.name, v.version, v.hash, JSON.stringify(v.exit), now, v.active ? 'papel' : 'retirada', v.note]);
        list.push({ strategy: st.name, version: v.version, hash: v.hash, exit: v.exit, status: v.active ? 'papel' : 'retirada', startedAt: now, note: v.note, conflict: false, ladder: PAPER }); continue;
      }
      seen.add(row.id);
      let exit: ExitRules = v.exit; try { exit = JSON.parse(row.numbers) as ExitRules; } catch { /* se usa la del archivo */ }
      const conflict = row.hash !== v.hash, status = v.active ? 'papel' : 'retirada';
      if (!conflict && row.status !== status && this.db) await this.db.query('UPDATE trials SET status = $1, ended_at = $2 WHERE id = $3', [status, status === 'retirada' ? now : '', row.id]);
      if (conflict) errors.push(`${st.name} v${v.version}: sus números cambiaron en el archivo. Cambiar un número es una versión NUEVA: deja la v${v.version} como estaba y agrega otra. Mientras tanto esa versión no abre posiciones.`);
      list.push({ strategy: st.name, version: v.version, hash: row.hash, exit, status: conflict ? 'conflicto' : status, startedAt: row.started_at, note: v.note, conflict, ladder: !conflict && status === 'papel' ? lad(row) : PAPER });
    }
    for (const row of rows) if (!seen.has(row.id) && !list.some((t) => t.strategy === row.strategy && t.version === Number(row.version))) { // ya no está en los archivos: sigue en la tabla, retirada
      let exit: ExitRules = { stopPct: this.cfg.criptoPaperRules.stopPct, takePct: this.cfg.criptoPaperRules.takePct, hours: this.cfg.criptoPaperRules.hours }; try { exit = JSON.parse(row.numbers) as ExitRules; } catch { /* la de siempre */ }
      if (row.status !== 'retirada' && this.db) await this.db.query("UPDATE trials SET status = 'retirada', ended_at = $1 WHERE id = $2", [now, row.id]);
      list.push({ strategy: row.strategy, version: Number(row.version), hash: row.hash, exit, status: 'retirada', startedAt: row.started_at, note: row.note, conflict: false, ladder: PAPER });
    }
    const msg = errors.join(' | ');
    if (msg && msg !== this.trialAlerted) { this.trialAlerted = msg; this.log.warn(`estrategias: ${msg}`); void this.alerts?.send(`🧪 Estrategias cripto: ${msg}`); }
    if (!msg) this.trialAlerted = '';
    this.trialCache = { at: Date.now(), list, errors };
    return this.trialCache;
  }
  /** Las reglas de salida de una posición: las de SU versión, tal como quedaron anotadas. */
  private async rulesOf(strategy: string, version: number): Promise<ExitRules> {
    const t = (await this.trials().catch(() => ({ list: [] as Trial[] }))).list.find((x) => x.strategy === strategy && x.version === Number(version));
    return t?.exit ?? { stopPct: this.cfg.criptoPaperRules.stopPct, takePct: this.cfg.criptoPaperRules.takePct, hours: this.cfg.criptoPaperRules.hours };
  }
  /** Versiones que hoy pueden abrir posiciones (en papel, sin conflicto), de la más vieja a la más nueva. */
  private async activeTrials(strategy = DEFAULT_STRATEGY): Promise<Trial[]> { return (await this.trials().catch(() => ({ list: [] as Trial[] }))).list.filter((t) => t.strategy === strategy && t.status === 'papel').sort((a, b) => a.version - b.version); }
  /** Para el panel: cada prueba con sus números, cuántas lleva y su juicio (después de costos; nunca antes de 30 cerradas). */
  async trialsView(): Promise<{ trials: (Trial & { open: number; judge: TrialVerdict })[]; errors: string[] }> {
    const { list, errors } = await this.trials(true);
    const rows = this.db ? await this.db.query<{ strategy: string; version: number; status: string; usd: number; price_in: number | null; price_out: number | null; q_out_usd: number | null }>(
      "SELECT strategy, version, status, usd, price_in, price_out, q_out_usd FROM cripto_paper WHERE business = $1 AND origin = 'auto' AND status IN ('abierta', 'cierre_pendiente', 'cerrada') ORDER BY id LIMIT 5000", [this.cfg.businessId]) : [];
    return { errors, trials: list.map((t) => {
      const mine = rows.filter((r) => r.strategy === t.strategy && Number(r.version) === t.version);
      const pnls = mine.filter((r) => r.status === 'cerrada').map((r) => (r.q_out_usd !== null && r.q_out_usd !== undefined ? Number(r.q_out_usd) - Number(r.usd) : paperPnl(Number(r.usd), r.price_in, r.price_out)?.pnl)).filter((x): x is number => typeof x === 'number');
      return { ...t, open: mine.filter((r) => r.status !== 'cerrada').length, judge: judge(pnls) };
    }) };
  }

  // ---- Escalera de talla: «real» = minijavi ANUNCIA el ticket y Javier lo opera a mano. Aquí nada firma ni ejecuta. ----
  /** Operaciones cerradas que salieron como ticket real de una versión (resultado de su posición en papel gemela, después de costos). */
  private async ladderOps(strategy: string, version: number): Promise<LadderOp[]> {
    if (!this.db) return [];
    const rows = await this.db.query<{ usd: number; price_in: number | null; price_out: number | null; at_out: string; q_out_usd: number | null }>("SELECT usd, price_in, price_out, at_out, q_out_usd FROM cripto_paper WHERE business = $1 AND strategy = $2 AND version = $3 AND is_real = 1 AND status = 'cerrada' ORDER BY id LIMIT 3000", [this.cfg.businessId, strategy, version]);
    return rows.map((r) => ({ at_out: r.at_out, pnl: r.q_out_usd !== null && r.q_out_usd !== undefined ? Number(r.q_out_usd) - Number(r.usd) : paperPnl(Number(r.usd), r.price_in, r.price_out)?.pnl ?? 0 }));
  }
  private async ladderSet(t: Trial, st: LadderState, event: string) {
    if (!this.db) return;
    const row = (await this.db.query<{ id: number; ladder_log: string }>('SELECT id, ladder_log FROM trials WHERE business = $1 AND strategy = $2 AND version = $3', [this.cfg.businessId, t.strategy, t.version]))[0]; if (!row) return;
    let log: unknown[] = []; try { log = JSON.parse(row.ladder_log || '[]'); } catch { /* vacío */ }
    log.push({ at: new Date().toISOString(), event: event.slice(0, 200), mode: st.mode, level: st.level });
    await this.db.query('UPDATE trials SET mode = $1, level = $2, level_since = $3, real_since = $4, best_balance = $5, ladder_log = $6 WHERE id = $7', [st.mode, st.level, st.levelSince, st.realSince, st.best, JSON.stringify(log.slice(-60)), row.id]);
    this.trialCache = undefined; this.usage?.add('cripto_escalera');
  }
  /** Cada vuelta: guarda el mejor saldo y, si toca, baja sola un escalón (del 25 % vuelve a papel). */
  async ladderTick(now = new Date()): Promise<string[]> {
    const out: string[] = [];
    for (const t of (await this.trials().catch(() => ({ list: [] as Trial[] }))).list.filter((x) => x.ladder.mode === 'real')) {
      await this.ready(); const L = (await this.limits.load(now)).effective[t.strategy]; if (!L) continue;
      const ops = await this.ladderOps(t.strategy, t.version), bal = balanceOf(L.bank_usd, ops, t.ladder.realSince);
      const why = dropReason(t.ladder, ops, L.bank_usd, L.stop_diario_pct, L.zona, now);
      if (why) {
        const down = prevLevel(t.ladder.level), iso = now.toISOString();
        const next: LadderState = down ? { ...t.ladder, level: down, levelSince: iso, best: bal } : { mode: 'papel', level: 0, levelSince: '', realSince: '', best: 0 };
        await this.ladderSet(t, next, `bajó sola: ${why}`);
        const msg = `🪜 Escalera cripto: ${t.strategy} v${t.version} bajó sola ${down ? `al ${down} % de la talla` : 'a PAPEL'} (${why}).`;
        out.push(msg); void this.alerts?.send(msg);
      } else if (bal > (t.ladder.best || 0) && this.db) { await this.db.query('UPDATE trials SET best_balance = $1 WHERE business = $2 AND strategy = $3 AND version = $4', [bal, this.cfg.businessId, t.strategy, t.version]); this.trialCache = undefined; }
    }
    return out;
  }
  /** Las órdenes de la escalera. Lo que aumenta riesgo (activar real, subir nivel) solo vale en la página y nunca con la parada total puesta. */
  async ladderRun(o: LadderOrder, ctx: { local: boolean }): Promise<{ text: string }> {
    if (raisesRisk(o) && !ctx.local) return { text: 'Eso no lo hago por aquí: activar real o subir de nivel solo se pide en la página, en modo dueño. No cambié nada.' };
    if (raisesRisk(o) && this.killed) return { text: 'No puedo: la parada total está activa. Solo tú la quitas, a mano en el servidor. No cambié nada.' };
    const { trials } = await this.trialsView(), name = (t: Trial) => `${t.strategy} v${t.version}`;
    const pick = (list: Trial[]) => (o.strategy ? list.filter((t) => t.strategy === o.strategy && t.version === o.version) : list);
    if (o.kind === 'activar') {
      const t = trials.find((x) => x.strategy === o.strategy && x.version === o.version);
      if (!t) return { text: `No existe la estrategia ${o.strategy} versión ${o.version}. No cambié nada.` };
      if (t.status !== 'papel') return { text: `${name(t)} no está activa (${t.status}): no se puede pasar a real.` };
      if (t.ladder.mode === 'real') return { text: `${name(t)} ya está en real, en el escalón del ${t.ladder.level} por ciento.` };
      if (t.judge.verdict !== 'pasa') return { text: `No la activo: ${name(t)} todavía no pasa su juicio en papel (${t.judge.text}). Sigue en papel.` };
      const ready = await this.autoStats();
      if (!ready.ready) return { text: `No la activo: falta la condición acordada para dinero real, ${ready.need} operaciones cerradas en papel con ganancia neta real (van ${ready.closed}, neto ${ready.net} dólares). Sigue en papel.` };
      await this.ready(); const L = (await this.limits.load()).effective[t.strategy]; if (!L) return { text: 'No la activo: el fusible no tiene límites válidos para esa estrategia.' };
      const iso = new Date().toISOString();
      await this.ladderSet(t, { mode: 'real', level: 25, levelSince: iso, realSince: iso, best: L.bank_usd }, 'activada por Javier');
      void this.alerts?.send(`🪜 Escalera cripto: ${name(t)} pasó a REAL en el escalón del 25 %. minijavi no ejecuta nada: te mandará cada ticket para que lo operes a mano.`);
      return { text: `Listo: ${name(t)} quedó en real, en el escalón del 25 por ciento de la talla. Yo no ejecuto nada: cada vez que el fusible deje pasar una posición te mando el ticket para que lo operes tú a mano.` };
    }
    const real = pick(trials.filter((t) => t.ladder.mode === 'real'));
    if (!real.length) return { text: o.strategy ? `${o.strategy} versión ${o.version} no está en real. No cambié nada.` : 'No hay ninguna estrategia en real. No cambié nada.' };
    if (real.length > 1) return { text: `Hay varias en real (${real.map(name).join(', ')}). Dime cuál: por ejemplo «${o.kind === 'subir' ? 'sube nivel' : 'vuelve a papel'} ${real[0].strategy} v${real[0].version}».` };
    const t = real[0];
    if (o.kind === 'papel') { await this.ladderSet(t, { mode: 'papel', level: 0, levelSince: '', realSince: '', best: 0 }, 'vuelta a papel por Javier'); return { text: `Listo: ${name(t)} volvió a papel. Ya no te mando tickets reales de esa estrategia.` }; }
    const can = canRaise(t.ladder, await this.ladderOps(t.strategy, t.version));
    if (!can.ok) return { text: `No subo de nivel: ${can.why}. ${name(t)} sigue en el ${t.ladder.level} por ciento.` };
    const up = nextLevel(t.ladder.level)!;
    await this.ladderSet(t, { ...t.ladder, level: up, levelSince: new Date().toISOString() }, `subió por Javier (${can.ops} operaciones, ${can.net} USD)`);
    return { text: `Listo: ${name(t)} subió al ${up} por ciento de la talla. El escalón anterior ganó ${String(can.net).replace('.', ',')} dólares en ${can.ops} operaciones.` };
  }

  // ---- Fusible de límites: lo único que decide si se abre una posición nueva y de qué tamaño ----
  /** Operaciones en papel que cuentan para el fusible (abiertas y cerradas recientes). */
  private async fuseTrades(strategy = DEFAULT_STRATEGY, version = 1): Promise<FuseTrade[]> {
    if (!this.db) return [];
    const rows = await this.db.query<{ mint: string; usd: number; status: string; price_in: number | null; price_out: number | null; at_in: string; at_out: string; q_out_usd: number | null }>(
      "SELECT mint, usd, status, price_in, price_out, at_in, at_out, q_out_usd FROM cripto_paper WHERE business = $1 AND strategy = $2 AND version = $3 AND status IN ('abierta', 'cierre_pendiente', 'cerrada') ORDER BY id DESC LIMIT 300", [this.cfg.businessId, strategy, version]);
    return rows.filter((r) => r.at_in).map((r) => {
      const open = r.status !== 'cerrada', usd = Number(r.usd);
      const pnl = open ? undefined : r.q_out_usd !== null && r.q_out_usd !== undefined ? Number(r.q_out_usd) - usd : r.price_in && r.price_out !== null ? usd * (Number(r.price_out) / Number(r.price_in)) - usd : undefined;
      return { mint: r.mint, usd, at_in: r.at_in, at_out: r.at_out || undefined, pnl, open };
    });
  }
  /** Cuánto costaría entrar y salir ahora mismo, en % del monto (cotización de Jupiter). Sin dato si no responde. */
  private async roundTripCost(mint: string, usd: number): Promise<number | undefined> {
    if (!this.cfg.criptoQuotes) return undefined;
    try { const b = await this.jupiter.buy(mint, usd); const sell = await this.jupiter.sell(mint, b.outAmount); return Math.round(((usd - sell.usd) / usd) * 10000) / 100; } catch { return undefined; }
  }
  /** Corre el fusible y deja su fila en fuse_log. Nunca lanza: si algo falla al preparar los datos, bloquea. */
  async fuseGate(q: { mint: string; name: string; light: string; liquidityUsd?: number | null; manual?: boolean; requestedUsd?: number; now?: Date; priceUsd?: number; pool?: string; strategy?: string; version?: number; scale?: number }): Promise<FuseResult & { logId?: number }> {
    const now = q.now ?? new Date(), light = (['verde', 'amarillo', 'rojo'].includes(q.light) ? q.light : '') as 'verde' | 'amarillo' | 'rojo' | '';
    const strategy = q.strategy ?? DEFAULT_STRATEGY, version = q.version ?? 1, key = `${strategy} v${version}`;
    let res: FuseResult;
    try {
      await this.ready(); const st = await this.limits.load(now);
      if (!st.ok && st.error && this.fuseAlerted !== st.error) { this.fuseAlerted = st.error; void this.alerts?.send(`🧯 Fusible cripto: ${st.error}. No se abre ninguna posición nueva hasta que se arregle. Las salidas siguen funcionando.`); }
      if (st.ok) this.fuseAlerted = '';
      const base = { strategy: key, mint: q.mint, light, manual: q.manual, requestedUsd: q.requestedUsd, liquidityUsd: q.liquidityUsd, trades: await this.fuseTrades(strategy, version), limits: scaled(st.effective[strategy], q.scale), now, kill: this.killed, paused: await this.stopPaused() };
      res = fuse(base);
      if (res.verdict === 'PASS') { const cost = await this.roundTripCost(q.mint, res.size_usd); if (cost !== undefined) res = fuse({ ...base, costPct: cost }); }
    } catch (e) { res = { verdict: 'BLOCK', code: 'error', reason: `el fusible no pudo reunir sus datos (${(e as Error).message.slice(0, 80)})`, size_usd: 0, numbers: {} }; }
    let logId: number | undefined;
    try {
      logId = (await this.db?.query<{ id: number }>('INSERT INTO fuse_log (business, at, strategy, mint, name, origin, verdict, code, reason, size_usd, numbers) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id',
        [this.cfg.businessId, now.toISOString(), key, q.mint, q.name.slice(0, 60), q.manual ? 'manual' : 'auto', res.verdict, res.code, res.reason.slice(0, 200), res.size_usd, JSON.stringify(res.numbers)]))?.[0]?.id;
    } catch (e) { this.log.warn(`fuse_log: ${(e as Error).message}`); if (res.verdict === 'PASS') res = { ...res, verdict: 'BLOCK', code: 'sin_registro', reason: 'no se pudo anotar la decisión del fusible: no se abre', size_usd: 0 }; }
    this.usage?.add(res.verdict === 'PASS' ? 'cripto_fusible_pass' : 'cripto_fusible_block');
    // Lo que el fusible bloqueó también va al libro sombra (salvo un token que ya está abierto: ese sí se está midiendo de verdad).
    if (res.verdict === 'BLOCK' && res.code !== 'repetido' && q.priceUsd) await this.shadowAdd({ mint: q.mint, name: q.name, pool: q.pool ?? '', why: 'fusible', detail: `${res.code}: ${res.reason}`, price: q.priceUsd });
    return { ...res, logId };
  }
  /** Panel «Límites del fusible» para la página del avatar. */
  async fusePanel() {
    const v = await this.limitsView(8), L = v.state.effective[v.strategy], F = v.state.file[v.strategy];
    const rows = L ? [...LIMIT_KEYS, 'horario' as const].map((k) => ({ key: k, label: LIMIT_LABEL[k], value: fmtLimit(k, L[k]), tomorrow: F && F[k] !== L[k] ? fmtLimit(k, F[k]) : '' })) : [];
    return {
      kind: 'fusible', title: 'Límites del fusible', ok: v.state.ok && !!L, error: v.state.ok ? (L ? '' : 'la estrategia no tiene límites vigentes hoy') : v.state.error ?? '',
      ticketUsd: L ? Math.round(L.bank_usd * Math.min(L.ticket_pct, CEIL.tokenPct)) / 100 : 0, zone: L?.zona ?? '', rows, ceil: v.ceil, stop: v.stop,
      log: v.log.map((r) => ({ at: String(r.at), name: String(r.name || `${String(r.mint).slice(0, 6)}…`), verdict: String(r.verdict), reason: String(r.reason), size: Number(r.size_usd) || 0, manual: r.origin === 'manual' })),
    };
  }
  private fuseText(p: Awaited<ReturnType<CriptoService['fusePanel']>>): string {
    const stop = p.stop.kill ? 'KILL está ACTIVO: no se abre nada hasta que Javier borre el archivo KILL en el servidor. ' : p.stop.paused ? 'Cripto está EN PAUSA: no hay posiciones nuevas (se quita con «sigue cripto» en la página). ' : '';
    if (!p.ok) return `${stop}El fusible NO tiene límites válidos (${p.error}): hoy no se abre ninguna posición nueva. Las salidas siguen funcionando.`;
    const blocks = p.log.filter((x) => x.verdict === 'BLOCK').length;
    return [`${stop}Límites que rigen hoy: ${p.rows.map((r) => `${r.label} ${r.value}${r.tomorrow ? ` (mañana ${r.tomorrow})` : ''}`).join('; ')}.`,
      `Cada posición nueva: ${p.ticketUsd} USD como máximo. Techos fijos en el código: un token ${p.ceil.tokenPct} % del banco, todo lo abierto ${p.ceil.totalPct} %.`,
      p.log.length ? `Últimas ${p.log.length} decisiones: ${p.log.length - blocks} pasaron y ${blocks} se bloquearon${blocks ? ` (la más reciente: ${p.log.find((x) => x.verdict === 'BLOCK')!.reason})` : ''}.` : 'El fusible aún no ha decidido nada.'].join('\n');
  }
  private async fuseLink(logId: number | undefined, paperId: number) { if (logId) await this.db?.query('UPDATE fuse_log SET paper_id = $1 WHERE id = $2', [paperId, logId]).catch(() => undefined); }
  /** Para el panel y la voz: lo que rige, lo que cambia mañana, los techos fijos y las últimas decisiones. */
  async limitsView(n = 20): Promise<{ state: LimitsState; ceil: typeof CEIL; strategy: string; stop: { paused: boolean; kill: boolean }; log: Record<string, unknown>[] }> {
    await this.ready(); const state = await this.limits.load();
    const log = (await this.db?.query<Record<string, unknown>>('SELECT id, at, mint, name, origin, verdict, code, reason, size_usd, numbers, paper_id FROM fuse_log WHERE business = $1 ORDER BY id DESC LIMIT $2', [this.cfg.businessId, Math.min(200, n)])) ?? [];
    return { state, ceil: CEIL, strategy: DEFAULT_STRATEGY, stop: await this.stopState(), log: log.map((r) => { let numbers: unknown = {}; try { numbers = JSON.parse(String(r.numbers)); } catch { /* vacío */ } return { ...r, numbers }; }) };
  }

  private timer?: NodeJS.Timeout;
  onModuleInit() {
    if (!this.enabled) return;
    void this.ready().then(() => this.limits.load()).then((st) => { if (!st.ok) this.log.warn(`fusible: ${st.error}`); }, (e) => this.log.warn(`fusible: ${(e as Error).message}`));
    if (this.db) { this.timer = setInterval(() => void this.checkOutcomes().catch((e) => this.log.warn(`revisión 24 h / 7 días: ${(e as Error).message}`)), 30 * 60_000); this.timer.unref?.(); }
    if (this.db) {
      const t = setTimeout(() => void this.tick(), 60_000); t.unref?.();
      this.listenTimer = setInterval(() => void this.tick(), this.cfg.criptoListenMin * 60_000); this.listenTimer.unref?.();
      if (this.cfg.criptoWatchS > 0 && this.cfg.criptoQuotes) { this.fastTimer = setInterval(() => void this.fastWatch(), this.cfg.criptoWatchS * 1000); this.fastTimer.unref?.(); }
      this.log.log(`escucha ${this.cfg.criptoListen ? `encendida (cada ${this.cfg.criptoListenMin} min, ${this.cfg.criptoListenPerDay} análisis al día)` : 'apagada'}; papel automático ${this.cfg.criptoPaperAuto ? 'encendido' : 'apagado'}; vigilancia de salidas ${this.cfg.criptoWatchS > 0 && this.cfg.criptoQuotes ? `cada ${this.cfg.criptoWatchS} s con Jupiter` : 'solo la lenta'}`);
    }
    if (!this.tools) return;
    this.tools.addOwnerTool('cripto_papel', {
      description:
        'Modo cripto, posiciones EN PAPEL (anotaciones, sin dinero ni billetera) y ranking del comité. ' +
        'nueva: Javier pide anotar una posición en papel de un token (mint) por un monto en dólares; NO queda abierta: va a la bandeja del panel → Cripto y se abre solo cuando él la aprueba ahí. ' +
        'cerrar: pide cerrar la posición en papel número N (también va a la bandeja). ver: posiciones en papel con su ganancia o pérdida en papel; en la pantalla muestra el panel con la gráfica del precio de cada posición abierta desde que se abrió (úsala cuando Javier pida ver, mostrar o graficar sus posiciones; NUNCA muestres otra gráfica en su lugar, por ejemplo la de Bitcoin). ranking: cuánto acertó cada miembro del comité según lo que pasó a las 24 horas y a los 7 días. ' +
        'Nunca aconsejes comprar ni vender; nunca digas que se ejecutó una operación real.',
      parameters: { type: 'object', properties: {
        accion: { type: 'string', enum: ['nueva', 'cerrar', 'ver', 'ranking'] },
        mint: { type: 'string', description: 'nueva: dirección del token, tal como la escribió Javier.' },
        monto_usd: { type: 'number', description: 'nueva: monto en dólares de la posición en papel.' },
        numero: { type: 'integer', description: 'cerrar: número de la posición.' },
      }, required: ['accion'] },
      run: async (args, ctx) => {
        const a = String(args.accion ?? 'ver');
        if ((a === 'nueva' || a === 'cerrar') && (ctx.auto || ctx.tainted)) return 'NO se anotó nada: eso solo se pide con palabras de Javier, no en un aviso automático ni en una respuesta que leyó datos de terceros. Si él lo pide, se hace.';
        if (a === 'nueva') { const r = await this.paperCreate(String(args.mint ?? ''), Number(args.monto_usd), isChat(ctx) ? String(ctx.source) : 'voz'); return r.ok ? `Quedó en la bandeja como la solicitud #${r.id}: posición EN PAPEL de ${r.usd} USD en ${r.name}. No está abierta: Javier la aprueba en el panel → Cripto, y ahí se anota el precio de ese momento. No hay dinero real.` : `NO se anotó: ${r.error}`; }
        if (a === 'cerrar') { const r = await this.paperClose(Number(args.numero), isChat(ctx) ? String(ctx.source) : 'voz'); return r.ok ? `La solicitud para cerrar la posición en papel #${Number(args.numero)} quedó en la bandeja del panel → Cripto. Se cierra cuando Javier la apruebe.` : `NO se pidió: ${r.error}`; }
        if (a === 'ranking') {
          const k = await this.ranking(), sh = k.shadow;
          const rank = !k.evaluated ? `Todavía no hay análisis con resultado: la primera revisión llega 24 horas después de cada análisis (${k.pending} esperando).`
            : `${k.evaluated} análisis con resultado${k.enough ? '' : ` (son pocos: con menos de ${20} el ranking no dice mucho)`}. ${k.rows.map((r) => `${r.who}: ${r.rate === null ? 'sin votos verde o rojo' : `${r.rate} % de aciertos`} en ${r.evaluated} (falsos verdes ${r.falseGreen}, falsas alarmas ${r.falseAlarm}, amarillos ${r.yellow})${r.brier === null ? '' : `, calibración Brier ${r.brier} (más bajo es mejor)`}`).join('; ')}.`;
          const book = sh.resolved || sh.pending || sh.contra.length
            ? `Libro sombra (cuenta hipotética, nada se abrió): dijo que no y habría ganado ${sh.missed.length} (${sh.missedUsd} USD que se dejaron de ganar); dijo que no y habría perdido ${sh.saved.length} (${Math.abs(sh.savedUsd)} USD que se evitaron); ${sh.pending} esperando su plazo. Contra el comité, Javier abrió ${sh.contra.length}${sh.contra.length ? ` (${sh.contraUsd} USD en las ya cerradas)` : ''}.`
            : 'El libro sombra todavía está vacío.';
          const colors = sh.colors.length ? `Por color, si se hubiera entrado con el mismo plan del papel (hipotético: con velas y sin los costos de entrar y salir; no cuenta para las cerradas en papel):\n${sh.colors.map((c) => `- ${colorLine(c)}`).join('\n')}` : '';
          const text = asData('Ranking del comité cripto', `${rank}\n${book}${colors ? `\n${colors}` : ''}`);
          if (!ctx.show || isChat(ctx)) return { text, untrusted: true };
          return { text: `${text}\n(En la pantalla quedó el panel con el ranking y las tres listas del libro sombra: dilo en una frase y resume.)`, untrusted: true, panel: { kind: 'ranking', title: 'Ranking y libro sombra', evaluated: k.evaluated, pending: k.pending, enough: k.enough, rows: k.rows, shadow: sh } };
        }
        const list = await this.paperList();
        if (!list.length) return 'No hay posiciones en papel.';
        const text = asData('Posiciones en papel', list.slice(0, 10).map((p) => `#${p.id} ${p.name}${p.origin === 'auto' ? ' (automática)' : ''}: ${p.usd} USD, ${p.status}${p.pnl ? `, ${p.pnl.pnl >= 0 ? 'gana' : 'pierde'} ${Math.abs(p.pnl.pnl)} USD (${p.pnl.pct} % desde la entrada) en papel` : ''}${p.exit_reason ? `, cerró por ${p.exit_reason}` : ''}${p.q_out_usd !== null && p.q_out_usd !== undefined ? `; con cotización real de Jupiter: ${(Number(p.q_out_usd) - Number(p.usd)).toFixed(2)} USD` : p.q_in_impact !== null && p.q_in_impact !== undefined ? `; al entrar, la compra real habría movido el precio ${Number(p.q_in_impact).toFixed(1)} %` : ''}`).join('\n'));
        if (!ctx.show || isChat(ctx)) return { text, untrusted: true }; // Telegram o la placa: sin pantalla, solo el texto
        return { text: `${text}\n(En la pantalla quedó el panel con la gráfica de cada posición abierta: dilo en una frase y resume las cifras.)`, untrusted: true, panel: (await this.paperPanel(list)) as unknown as Record<string, unknown> };
      },
    });
    this.tools.addOwnerTool('billetera', {
      description:
        'Modo cripto: la BILLETERA DEL BOT (dinero real en Solana), que maneja un servicio aparte llamado firmante con topes propios. ' +
        'estado: dirección, saldo en SOL, posiciones abiertas, ganancia o pérdida realizada y si está apagado o bloqueado. apagar: detiene el bot (no compra ni vende nada más). ' +
        'encender: lo vuelve a prender (solo si Javier lo pide con sus palabras). En esta etapa el bot NO compra con las señales del comité: solo existe la billetera y una compra de prueba que Javier hace desde el panel. ' +
        'Retiros: solo desde el panel y solo a su dirección de Binance. Nunca aconsejes comprar ni vender.',
      parameters: { type: 'object', properties: { accion: { type: 'string', enum: ['estado', 'apagar', 'encender'] } }, required: ['accion'] },
      run: async (args, ctx) => {
        if (!this.firmante.configured) return 'La billetera del bot todavía no existe: falta montar el servicio firmante (FIRMANTE_URL y FIRMANTE_TOKEN).';
        const a = String(args.accion ?? 'estado');
        try {
          if (a === 'apagar') { await this.firmante.off('pedido por Javier en la conversación', 'voz'); this.alerts?.send('🛑 Bot cripto APAGADO por voz. No compra ni vende hasta que lo enciendas.'); return 'Bot apagado: no compra ni vende nada más hasta que Javier lo encienda.'; }
          if (a === 'encender') { if (ctx.auto || ctx.tainted) return 'NO se encendió: eso solo se pide con palabras de Javier.'; await this.firmante.on('voz'); this.alerts?.send('🟢 Bot cripto encendido por voz.'); return 'Bot encendido.'; }
          const st = await this.firmante.status();
          const px = st.sol === null || st.sol === undefined ? undefined : await this.solUsd();
          return { text: asData('Billetera del bot', this.walletText({ ...st, usd: px ? Math.round(Number(st.sol) * px * 100) / 100 : undefined })), untrusted: true };
        } catch (e) { return `El firmante no respondió bien: ${(e as Error).message}`; }
      },
    });
    this.tools.addOwnerTool('cripto_escucha', {
      description:
        'Modo cripto: la ESCUCHA (cada pocos minutos mira los tokens nuevos de Solana en tendencia, los filtra y manda al comité los que pasan) y el PAPEL AUTOMÁTICO (con verde abre sola una posición en papel de prueba y la cierra sola por reglas). ' +
        'estado: qué hizo hoy, qué encontró y cómo va el papel automático (ganancia neta en papel, aciertos, si ya cumple la condición para pensar en dinero real). pausar / reanudar: apaga o prende la escucha. ' +
        'Nada de esto mueve dinero: no hay billetera ni se firma nada. Nunca aconsejes comprar ni vender.',
      parameters: { type: 'object', properties: { accion: { type: 'string', enum: ['estado', 'pausar', 'reanudar'] } }, required: ['accion'] },
      run: async (args, ctx) => {
        const a = String(args.accion ?? 'estado');
        if (a === 'reanudar' && (ctx.auto || ctx.tainted)) return 'NO se reanudó: eso solo se pide con palabras de Javier.';
        if (a === 'pausar' || a === 'reanudar') { await this.setPaused(a === 'pausar'); return a === 'pausar' ? 'Escucha cripto en pausa: no se miran tokens nuevos ni se abren posiciones en papel nuevas. Las abiertas se siguen vigilando y cerrando por sus reglas.' : 'Escucha cripto reanudada.'; }
        const st = await this.listenStatus();
        return { text: asData('Escucha cripto', this.listenText(st)), untrusted: true };
      },
    });
    this.tools.addOwnerOrder?.((text) => { const o = ladderOrder(text); return o ? JSON.stringify(o) : null; }, (o, ctx) => this.ladderRun(JSON.parse(o) as LadderOrder, ctx));
    this.tools.addOwnerOrder?.((text) => stopWord(text), (word, ctx) => this.stopOrder(word as StopWord, ctx));
    this.tools.addOwnerTool('cripto_limites', {
      description:
        'Modo cripto: los LÍMITES del fusible, el código que decide si se abre una posición nueva y de qué tamaño (después del comité; ningún modelo cambia una talla). ' +
        'ver: los límites que rigen hoy, lo que cambia mañana y las últimas decisiones del fusible (queda el panel en pantalla). ' +
        'endurecer: SOLO para hacer un límite MÁS ESTRICTO cuando Javier lo pide («baja el ticket a 5 %», «máximo una abierta»); aplica al instante. ' +
        'AFLOJAR un límite NO se puede desde aquí por ningún motivo: solo Javier, editando limits.json a mano, y cuenta desde el día siguiente. Si lo pide, díselo así y no lo intentes. Nunca aconsejes comprar ni vender.',
      parameters: { type: 'object', properties: {
        accion: { type: 'string', enum: ['ver', 'endurecer'] },
        campo: { type: 'string', enum: [...LIMIT_KEYS, 'horario'], description: 'ticket_pct = % del banco por posición · max_abiertas · stop_diario_pct y stop_semanal_pct = pérdida máxima en % del banco · perdidas_seguidas · tope_costos_pct = costo máximo de entrar y salir · tope_pool_pct = % máximo de la liquidez del pool · bank_usd = banco · horario = «HH:MM-HH:MM».' },
        valor: { type: 'string', description: 'El valor nuevo: un número, o el horario «HH:MM-HH:MM».' },
      }, required: ['accion'] },
      run: async (args, ctx) => {
        if (String(args.accion ?? 'ver') === 'endurecer') {
          if (ctx.auto || ctx.tainted) return 'NO se cambió: un límite solo se cambia con palabras de Javier.';
          const key = String(args.campo ?? '') as LimitKey | 'horario', raw = String(args.valor ?? '').trim().replace(',', '.').replace(/\s*%$/, '');
          if (key !== 'horario' && !(LIMIT_KEYS as readonly string[]).includes(key)) return 'NO se cambió: di cuál límite (ticket, máximo de abiertas, pérdida diaria o semanal, pérdidas seguidas, costos, pool, banco u horario).';
          const value = key === 'horario' ? raw : Number(raw);
          if (key !== 'horario' && !Number.isFinite(value as number)) return 'NO se cambió: falta el número.';
          await this.ready(); const r = await this.limits.tighten(DEFAULT_STRATEGY, key, value);
          if (!r.ok) return `NO se cambió: ${r.error}.`;
          this.usage?.add('cripto_limites_endurecidos');
          return { text: `Listo: ${LIMIT_LABEL[key]} pasó de ${r.from} a ${r.to} y ya rige. Para volver a subirlo, Javier debe editar limits.json a mano y contará desde mañana.`, panel: (await this.fusePanel()) as unknown as Record<string, unknown> };
        }
        const p = await this.fusePanel();
        return { text: asData('Fusible cripto', this.fuseText(p)), untrusted: true, panel: p as unknown as Record<string, unknown> };
      },
    });
    this.tools.addOwnerTool('analizar_token', {
      description:
        'Modo cripto: pide al comité de tres modelos (DeepSeek, Claude Code y GPT) su señal de RIESGO DE RUG sobre un token de Solana: semáforo verde, amarillo o rojo, con confianza y motivos. ' +
        'Úsala cuando Javier pegue o escriba la dirección (mint) de un token y pida analizarlo. Tarda hasta dos minutos y avisa al terminar. ' +
        'Es una señal de riesgo, NUNCA una recomendación de compra ni de venta: no aconsejes invertir. Cuenta el resultado en máximo dos frases.',
      parameters: { type: 'object', properties: { mint: { type: 'string', description: 'Dirección del token (mint), tal como la escribió Javier.' } }, required: ['mint'] },
      run: async (args, ctx) => {
        const mint = cleanMint(args.mint);
        if (!mint) return 'NO se analizó: eso no es una dirección de token de Solana válida. Pídele a Javier que la pegue completa por el chat.';
        const done = this.cached(mint);
        if (done) return { text: asData('Comité cripto', `${done.text}\n(Resultado de hace ${Math.round((Date.now() - Date.parse(done.at)) / 60_000)} min.)`), untrusted: true, panel: this.panel(done) as unknown as Record<string, unknown> };
        const show = ctx.show ? (p: CriptoPanel) => ctx.show!({ type: 'panel', ...p }) : undefined;
        const job = this.analyze(mint, show);
        if (!ctx.notify) { const a = await job; return { text: asData('Comité cripto', a.text), untrusted: true }; }
        job.then((a) => ctx.notify!({ text: `(Aviso del sistema: terminó el análisis de riesgo que pidió Javier. Cuéntaselo en máximo dos frases: el color y el motivo principal. Es una señal de riesgo de rug, no una recomendación de compra.)\n${asData('Comité cripto', a.text)}`, panel: this.panel(a) as unknown as Record<string, unknown> }),
          (e) => ctx.notify!({ text: `(Aviso del sistema: el análisis del token no se pudo hacer: ${(e as Error).message}. Díselo a Javier.)` }));
        return `Empecé el análisis del token con el comité. Tarda hasta ${this.cfg.criptoTimeoutS} segundos; avisaré al terminar. Díselo a Javier en una frase.`;
      },
    });
  }

  /** Estado para el panel: ¿responde el gateway, qué herramientas de lectura ofrece y quién vota? */
  async status() {
    if (!this.enabled) return { enabled: false };
    const health = this.gateway.configured ? await this.gateway.health() : false;
    const tools = health ? (await this.gateway.list()).map((t) => `${t.seat}/${t.name}`) : [];
    return { enabled: true, gateway: { configured: this.gateway.configured, health, tools }, committee: this.voters().map((v) => v.label),
      recent: this.recent.slice(0, 10).map((a) => ({ id: a.id, mint: a.mint, at: a.at, seconds: a.seconds, name: a.evidence.gecko?.name, tally: tally(a.ballots), light: a.verdict.light, by: a.verdict.by, review: a.verdict.review, ballots: a.ballots })), pendingReview: (await this.history(100, true)).length };
  }

  private cached(mint: string) { const a = this.recent.find((x) => x.mint === mint); return a && Date.now() - Date.parse(a.at) < 10 * 60_000 ? a : undefined; }

  /** Quién vota hoy: cada miembro solo si está configurado. */
  voters(): { id: VoterId; label: string; ask: (e: Evidence, ms: number) => Promise<Ballot> }[] {
    const out: { id: VoterId; label: string; ask: (e: Evidence, ms: number) => Promise<Ballot> }[] = [];
    if (this.deepseek && this.cfg.deepseekApiKey) out.push({ id: 'deepseek', label: 'DeepSeek', ask: (e, ms) => this.askApi('deepseek', 'DeepSeek', e, Math.min(ms, 45_000), async (prompt, signal) => (await this.deepseek!.json([{ role: 'user', content: prompt }], 600, signal)).text) });
    if (this.cfg.claudeToken && this.cfg.claudeBin) out.push({ id: 'claude', label: `Claude Code (${this.claudeModel().label})`, ask: (e, ms) => this.askClaude(e, ms) });
    if (this.capable?.enabled) out.push({ id: 'gpt', label: this.capable.label, ask: (e, ms) => this.askApi('gpt', this.capable!.label, e, ms, async (prompt, signal) => {
      let text = ''; for await (const ev of this.capable!.chat([{ role: 'system', content: 'Responde solo con JSON.' }, { role: 'user', content: prompt }], [], signal, 1500)) if (ev.type === 'text') text += ev.delta; return text;
    }) });
    return out;
  }
  private claudeModel() { const k = this.cfg.criptoClaudeModel.toLowerCase(); return MODELS.find((m) => k && (k.includes(m.key) || k === m.id)) ?? MODELS.find((m) => m.id === this.cfg.claudeModel || m.key === this.cfg.claudeModel) ?? { key: '', id: this.cfg.claudeModel, label: this.cfg.claudeModel || 'por defecto' }; }

  /** DeepSeek y GPT: una pregunta y, si el formato no cumple, UNA más con el error. Nunca lanza: lo que falla es abstención. */
  private async askApi(voter: VoterId, label: string, e: Evidence, ms: number, call: (prompt: string, signal: AbortSignal) => Promise<string>): Promise<Ballot> {
    const t0 = Date.now(), signal = AbortSignal.timeout(ms), secs = () => Math.round((Date.now() - t0) / 1000);
    let error = '';
    for (let i = 0; i < 2; i++) {
      try {
        const p = parseVote(await call(votePrompt(e, error || undefined), signal));
        if (p.ok) return { voter, label, ok: true, vote: p.vote, abstain: p.abstain, seconds: secs() };
        error = p.error;
      } catch (err) { return { voter, label, ok: false, abstain: signal.aborted ? `no respondió en ${Math.round(ms / 1000)} s` : `falló: ${String((err as Error).message).slice(0, 120)}`, seconds: secs() }; }
    }
    return { voter, label, ok: false, abstain: `respuesta inválida (${error})`, seconds: secs() };
  }

  /**
   * Claude Code: el mismo lector de solo lectura del taller (usuario `taller`, ganchos, sin sesión, Read/Glob/Grep), en una
   * carpeta vacía que se borra al terminar. La evidencia va en el prompt: Claude Code no recibe tokens del gateway.
   */
  private async askClaude(e: Evidence, ms: number): Promise<Ballot> {
    const t0 = Date.now(), label = `Claude Code (${this.claudeModel().label})`;
    const base = resolve(this.cfg.dataDir, 'cripto', 'comite'), dir = resolve(base, randomBytes(8).toString('hex'));
    try {
      for (const d of [resolve(this.cfg.dataDir, 'cripto'), base, dir]) { mkdirSync(d, { recursive: true }); chmodSync(d, 0o755); }
      const out = await askReader(dir, (err) => votePrompt(e, err), (text) => { const p = parseVote(text); return p.ok ? { ok: true, value: p } : p; },
        { claudeBin: this.cfg.claudeBin, token: this.cfg.claudeToken, user: this.cfg.tallerUser, model: this.claudeModel().id, seconds: Math.round(ms / 1000), nice: this.cfg.tallerNice, extraArgs: hookArgs(this.cfg.tallerHooks) });
      const secs = Math.round((Date.now() - t0) / 1000);
      return out.ok ? { voter: 'claude', label, ok: true, vote: out.value.vote, abstain: out.value.abstain, seconds: secs } : { voter: 'claude', label, ok: false, abstain: out.error.slice(0, 160), seconds: secs };
    } catch (err) { return { voter: 'claude', label, ok: false, abstain: `falló: ${(err as Error).message.slice(0, 120)}`, seconds: Math.round((Date.now() - t0) / 1000) }; }
    finally { try { rmSync(dir, { recursive: true, force: true }); } catch { /* carpeta ya borrada o del usuario taller */ } }
  }


  /**
   * Jev decide solo si está configurado (la capa de decisiones lo tiene como proveedor principal), respondió él mismo (sin
   * respaldo), no está en modo sombra y no fue el valor por defecto. Lo demás: undefined o no usable, y decide la mayoría.
   */
  private async askJev(e: Evidence, ballots: Ballot[]): Promise<{ light: string; confidence: number | null; usable: boolean } | undefined> {
    if (!this.decisions?.graded) return undefined;
    try {
      const d = await this.decisions.decide('cripto_semaforo', { evidencia: e.text, comite: ballots.map((b) => (b.vote ? `${b.label}: ${b.vote.light} (${b.vote.confidence}) ${b.vote.reasons.join(' ')}` : `${b.label}: abstención`)) },
        QUESTIONS.cripto_semaforo, { subject: e.mint });
      const r = d.decided.riesgo, used = d.answers.riesgo;
      return { light: String(r.value), confidence: r.confidence, usable: !d.shadow && used.by === 'jev' && !used.backup };
    } catch (err) { this.log.warn(`Jev no respondió: ${(err as Error).message}`); return undefined; }
  }

  /** Bitácora: una fila por análisis. Nunca detiene el análisis si la base falla. */
  private async save(a: Analysis, source = ''): Promise<number | undefined> {
    if (!this.db) return undefined;
    const g = a.evidence.gecko, v = a.verdict;
    try {
      const rows = await this.db.query<{ id: number }>('INSERT INTO cripto_analyses (business, at, mint, name, symbol, light, decided_by, reason, jev_light, jev_conf, review, price_usd, liquidity_usd, mcap_usd, seconds, ballots, evidence, source) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id',
        [this.cfg.businessId, a.at, a.mint, g?.name ?? '', g?.symbol ?? '', v.light, v.by, v.reason.slice(0, 300), v.jev?.light ?? '', v.jev?.confidence ?? null, v.review ? 1 : 0, g?.priceUsd ?? null, g?.liquidityUsd ?? null, g?.marketCapUsd ?? null, a.seconds, JSON.stringify(a.ballots), a.evidence.text.slice(0, 9000), source]);
      const id = rows[0]?.id;
      // Lo que el comité vetó (no dio verde) queda en el libro sombra con la entrada que habría tenido.
      if (v.light !== 'verde' && g?.priceUsd) await this.shadowAdd({ mint: a.mint, name: g.name ?? '', pool: g.pool ?? '', analysisId: id, why: 'comite', detail: v.light, price: g.priceUsd });
      return id;
    } catch (err) { this.log.error(`No se pudo guardar el análisis: ${(err as Error).message}`); return undefined; }
  }

  // ---- Libro sombra: lo vetado y lo bloqueado, con el plan que habría tenido, y cómo habría terminado. Nunca abre nada. ----
  private async shadowAdd(q: { mint: string; name: string; pool: string; analysisId?: number; why: 'comite' | 'fusible'; detail: string; price: number; size?: number }) {
    if (!this.db || !(q.price > 0)) return;
    try {
      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      if ((await this.db.query('SELECT id FROM shadow_book WHERE business = $1 AND mint = $2 AND at > $3 LIMIT 1', [this.cfg.businessId, q.mint, since])).length) return; // una vez por token y día
      const act = await this.activeTrials(), plan = planFor(q.price, act.length ? act[act.length - 1].exit : this.cfg.criptoPaperRules);
      let size = q.size ?? 0;
      if (!(size > 0)) { await this.ready(); const L = (await this.limits.load()).effective[DEFAULT_STRATEGY]; size = L ? Math.round(L.bank_usd * Math.min(L.ticket_pct, CEIL.tokenPct)) / 100 : this.cfg.criptoPaperRules.usd; }
      await this.db.query('INSERT INTO shadow_book (business, at, mint, name, pool, analysis_id, why, detail, entry_price, stop_price, take_price, hours, size_usd) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)',
        [this.cfg.businessId, new Date().toISOString(), q.mint, q.name.slice(0, 60), q.pool.slice(0, 80), q.analysisId ?? null, q.why, q.detail.slice(0, 200), plan.entry, plan.stop, plan.take, plan.hours, size]);
      this.usage?.add('cripto_sombra');
    } catch (e) { this.log.warn(`libro sombra: ${(e as Error).message}`); }
  }
  /** Completa cómo habría terminado cada fila cuando ya pasó su plazo (velas desde la entrada), y el precio a los 7 días. Pocas por vuelta. */
  async shadowResolve(now = Date.now(), max = 3): Promise<number> {
    if (!this.db || max <= 0) return 0;
    const rows = await this.db.query<{ id: number; at: string; mint: string; pool: string; entry_price: number; stop_price: number; take_price: number; hours: number; size_usd: number; status: string; at_7d: string }>(
      "SELECT id, at, mint, pool, entry_price, stop_price, take_price, hours, size_usd, status, at_7d FROM shadow_book WHERE business = $1 AND (status = 'pendiente' OR at_7d = '') ORDER BY id LIMIT 200", [this.cfg.businessId]);
    let done = 0;
    for (const r of rows) {
      if (done >= max) break;
      const t0 = Date.parse(r.at), age = now - t0, plan = { entry: Number(r.entry_price), stop: Number(r.stop_price), take: Number(r.take_price), hours: Number(r.hours) };
      try {
        if (r.status === 'pendiente' && age >= plan.hours * 3600_000) {
          let res = r.pool ? simulate(plan, await this.gecko.since(r.pool, t0, now), t0) : undefined;
          if (!res) { const snap = await this.gecko.snapshot(r.mint); res = snap?.priceUsd ? fromPrice(plan, snap.priceUsd, age / 3600_000) : undefined; }
          if (res) await this.db.query("UPDATE shadow_book SET status = 'resuelto', exit_reason = $1, exit_pct = $2, pnl_usd = $3, hours_in = $4, resolved_at = $5 WHERE id = $6", [res.exit, res.pct, Math.round(Number(r.size_usd) * res.pct) / 100, res.hoursIn, new Date(now).toISOString(), r.id]);
          else if (age >= 8 * 24 * 3600_000) await this.db.query("UPDATE shadow_book SET status = 'sin_datos', resolved_at = $1 WHERE id = $2", [new Date(now).toISOString(), r.id]);
          else continue;
          this.usage?.add('cripto_sombra_resueltos'); done++;
        } else if (!r.at_7d && r.status !== 'pendiente' && age >= 7 * 24 * 3600_000) {
          const snap = await this.gecko.snapshot(r.mint);
          await this.db.query('UPDATE shadow_book SET price_7d = $1, at_7d = $2 WHERE id = $3', [snap?.priceUsd ?? null, new Date(now).toISOString(), r.id]); done++;
        }
      } catch (e) { this.log.warn(`libro sombra, fila ${r.id}: ${(e as Error).message}`); break; } // tope o caída: se reintenta en la próxima vuelta
    }
    return done;
  }
  /** Las tres listas: dijo que no y habría ganado, dijo que no y habría perdido, y lo que Javier abrió contra el comité. */
  async shadow() {
    if (!this.db) return shadowLists([], []);
    const rows = await this.db.query<ShadowRow>('SELECT id, at, mint, name, why, detail, size_usd, status, exit_reason, exit_pct, pnl_usd FROM shadow_book WHERE business = $1 ORDER BY id DESC LIMIT 2000', [this.cfg.businessId]);
    const mine = await this.db.query<{ id: number; name: string; mint: string; usd: number; status: string; price_in: number | null; price_out: number | null }>("SELECT id, name, mint, usd, status, price_in, price_out FROM cripto_paper WHERE business = $1 AND contra = 1 AND status IN ('abierta', 'cierre_pendiente', 'cerrada') ORDER BY id DESC LIMIT 50", [this.cfg.businessId]);
    const contra: ContraRow[] = mine.map((m) => ({ id: m.id, name: m.name || `${m.mint.slice(0, 6)}…`, usd: Number(m.usd), status: m.status, pnl: m.status === 'cerrada' ? paperPnl(Number(m.usd), m.price_in, m.price_out)?.pnl ?? null : null }));
    return shadowLists(rows.map((r) => ({ ...r, name: r.name || `${r.mint.slice(0, 6)}…` })), contra);
  }

  /** Para el panel: los últimos análisis (los que esperan revisión primero si se pide). */
  history(limit = 50, onlyReview = false) {
    if (!this.db) return Promise.resolve([]);
    return this.db.query(`SELECT id, at, mint, name, symbol, source, light, decided_by, reason, jev_light, jev_conf, review, reviewed_at, review_note, price_usd, liquidity_usd, mcap_usd, seconds, ballots, price_24h, liquidity_24h, at_24h, price_7d, liquidity_7d, at_7d FROM cripto_analyses WHERE business = $1${onlyReview ? ' AND review = 1 AND reviewed_at = \'\'' : ''} ORDER BY id DESC LIMIT $2`, [this.cfg.businessId, Math.min(500, Math.max(1, limit))]);
  }
  /** Javier marca como revisado un análisis sin mayoría (no cambia el semáforo: queda su nota). */
  async markReviewed(id: number, note: string) {
    if (!this.db) return false;
    const r = await this.db.query('UPDATE cripto_analyses SET reviewed_at = $1, review_note = $2 WHERE id = $3 AND business = $4 AND review = 1 AND reviewed_at = \'\' RETURNING id', [new Date().toISOString(), String(note ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 300), id, this.cfg.businessId]);
    return r.length > 0;
  }

  /** Velas de 1 h, 24 h y 7 días del pool principal (GeckoTerminal). Lo que falle queda vacío: el panel lo dice. */
  private async candles(e: Evidence): Promise<Partial<Record<'1h' | '24h' | '7d', Candle[]>>> {
    const pool = e.gecko?.pool; if (!pool) return {};
    const out: Partial<Record<'1h' | '24h' | '7d', Candle[]>> = {};
    for (const r of ['24h', '1h', '7d'] as const) { try { out[r] = await this.gecko.candles(pool, r); } catch (err) { this.log.warn(`velas ${r}: ${(err as Error).message}`); } }
    return out;
  }
  /** El panel final de un análisis (también para uno ya hecho que se vuelve a pedir). */
  panel(a: Analysis): CriptoPanel { return buildPanel({ mint: a.mint, stage: 'listo', evidence: a.evidence, members: a.ballots.map((b) => ({ voter: b.voter, label: b.label })), ballots: a.ballots, verdict: a.verdict, candles: a.candles }); }

  // ---- Fase 5: qué pasó después (24 h y 7 días), ranking y posiciones en papel ----
  /** Cada 30 min: anota precio y liquidez de los análisis que cumplieron 24 h o 7 días. Pocos por vuelta (tope de GeckoTerminal). */
  async checkOutcomes(now = Date.now(), max = 3): Promise<number> {
    if (!this.db) return 0;
    const due = await this.db.query<{ id: number; mint: string; at: string; at_24h: string; at_7d: string }>(
      "SELECT id, mint, at, at_24h, at_7d FROM cripto_analyses WHERE business = $1 AND (at_24h = '' OR at_7d = '') ORDER BY id LIMIT 200", [this.cfg.businessId]);
    let done = 0;
    for (const r of due) {
      if (done >= max) break;
      const age = now - Date.parse(r.at), slot = !r.at_24h && age >= 24 * 3600_000 ? '24h' : r.at_24h && !r.at_7d && age >= 7 * 24 * 3600_000 ? '7d' : '';
      if (!slot) continue;
      let snap; try { snap = await this.gecko.snapshot(r.mint); } catch (e) { this.log.warn(`revisión ${slot} de ${r.mint.slice(0, 6)}…: ${(e as Error).message}`); break; } // tope o caída: se reintenta en la próxima vuelta
      const col = slot === '24h' ? ['price_24h', 'liquidity_24h', 'at_24h'] : ['price_7d', 'liquidity_7d', 'at_7d'];
      await this.db.query(`UPDATE cripto_analyses SET ${col[0]} = $1, ${col[1]} = $2, ${col[2]} = $3 WHERE id = $4`, [snap?.priceUsd ?? null, snap?.liquidityUsd ?? null, new Date(now).toISOString(), r.id]);
      this.usage?.add('cripto_revisiones'); done++;
    }
    done += await this.shadowResolve(now, max - done).catch((e) => { this.log.warn(`libro sombra: ${(e as Error).message}`); return 0; });
    return done;
  }

  async ranking() {
    if (!this.db) return { rows: [], evaluated: 0, pending: 0, enough: false, shadow: shadowLists([], []) };
    const rows = await this.db.query<OutcomeRow & { light: string; jev_light: string; jev_conf: number | null; ballots: string }>('SELECT light, jev_light, jev_conf, ballots, price_usd, liquidity_usd, price_24h, liquidity_24h, at_24h, price_7d, liquidity_7d, at_7d FROM cripto_analyses WHERE business = $1 ORDER BY id DESC LIMIT 2000', [this.cfg.businessId]);
    return { ...ranking(rows), shadow: await this.shadow() };
  }
  /** Resultado de cada análisis (para la bitácora del panel). */
  outcomeOf(r: OutcomeRow) { return outcome(r); }

  async paperCreate(mint: string, usd: number, via: string): Promise<{ ok: true; id: number; usd: number; name: string } | { ok: false; error: string }> {
    if (!this.db) return { ok: false, error: 'no hay base de datos' };
    const m = cleanMint(mint); if (!m) return { ok: false, error: 'esa no es una dirección de token de Solana válida' };
    if (!Number.isFinite(usd) || usd < 1 || usd > 1_000_000) return { ok: false, error: 'el monto debe ser entre 1 y 1.000.000 dólares' };
    const open = await this.db.query("SELECT id FROM cripto_paper WHERE business = $1 AND status IN ('pendiente', 'abierta', 'cierre_pendiente')", [this.cfg.businessId]);
    if (open.length >= 50) return { ok: false, error: 'ya hay 50 posiciones en papel abiertas o en la bandeja' };
    const last = (await this.db.query<{ id: number; name: string; symbol: string }>('SELECT id, name, symbol FROM cripto_analyses WHERE business = $1 AND mint = $2 ORDER BY id DESC LIMIT 1', [this.cfg.businessId, m]))[0];
    let name = last?.name ?? '', symbol = last?.symbol ?? '';
    if (!name) { try { const g = await this.gecko.snapshot(m); name = g?.name ?? ''; symbol = g?.symbol ?? ''; } catch { /* sin nombre */ } }
    const amount = Math.round(usd * 100) / 100;
    const r = await this.db.query<{ id: number }>("INSERT INTO cripto_paper (business, at, mint, name, symbol, usd, status, via, analysis_id) VALUES ($1, $2, $3, $4, $5, $6, 'pendiente', $7, $8) RETURNING id",
      [this.cfg.businessId, new Date().toISOString(), m, name.slice(0, 60), symbol.slice(0, 20), amount, via.slice(0, 20), last?.id ?? null]);
    this.usage?.add('cripto_papel');
    return { ok: true, id: r[0].id, usd: amount, name: name || `${m.slice(0, 6)}…` };
  }

  async paperClose(id: number, _via: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.db) return { ok: false, error: 'no hay base de datos' };
    const r = await this.db.query("UPDATE cripto_paper SET status = 'cierre_pendiente' WHERE id = $1 AND business = $2 AND status = 'abierta' RETURNING id", [id, this.cfg.businessId]);
    return r.length ? { ok: true } : { ok: false, error: `no hay una posición en papel abierta con el número ${id}` };
  }

  /** Bandeja: Javier aprueba (se anota el precio público de ese momento) o descarta. Solo una decisión cuenta. Nunca hay dinero. */
  async paperDecide(id: number, approve: boolean): Promise<{ ok: boolean; error?: string; price?: number }> {
    if (!this.db) return { ok: false, error: 'no hay base de datos' };
    const row = (await this.db.query<{ mint: string; status: string; name: string; usd: number }>('SELECT mint, status, name, usd FROM cripto_paper WHERE id = $1 AND business = $2', [id, this.cfg.businessId]))[0];
    if (!row || !['pendiente', 'cierre_pendiente'].includes(row.status)) return { ok: false, error: 'no hay nada en la bandeja con ese número' };
    const now = new Date().toISOString();
    if (!approve) {
      const next = row.status === 'pendiente' ? 'descartada' : 'abierta';
      const r = await this.db.query('UPDATE cripto_paper SET status = $1, decided_at = $2 WHERE id = $3 AND status = $4 RETURNING id', [next, now, id, row.status]);
      if (r.length) this.showPaper(row.status === 'pendiente' ? `Descartaste la solicitud #${id}.` : `Dejaste abierta la posición #${id}: no se cerró.`);
      return r.length ? { ok: true } : { ok: false, error: 'ya se decidió' };
    }
    let price: number | undefined, liq: number | undefined, pool: string | undefined; try { const g = await this.gecko.snapshot(row.mint); price = g?.priceUsd; liq = g?.liquidityUsd; pool = g?.pool; } catch { /* abajo */ }
    if (!price) return { ok: false, error: 'GeckoTerminal no dio el precio en este momento: no se puede anotar. Intenta en un minuto.' };
    // Abrir pasa por el fusible aunque la pida Javier (queda anotado si va contra el comité). Cerrar nunca lo consulta.
    let size: number | undefined, fuseId: number | undefined, contra = 0, ver = 1;
    if (row.status === 'pendiente') {
      const last = (await this.db.query<{ light: string }>('SELECT light FROM cripto_analyses WHERE business = $1 AND mint = $2 ORDER BY id DESC LIMIT 1', [this.cfg.businessId, row.mint]))[0];
      const act = await this.activeTrials(); ver = act.length ? act[act.length - 1].version : 1;
      const f = await this.fuseGate({ mint: row.mint, name: row.name ?? '', light: last?.light ?? '', liquidityUsd: liq, manual: true, requestedUsd: Number(row.usd), priceUsd: price, pool, version: ver });
      if (f.verdict !== 'PASS') return { ok: false, error: `el fusible lo bloqueó: ${f.reason}. La solicitud sigue en la bandeja.` };
      size = f.size_usd; fuseId = f.logId; contra = f.numbers.contra_comite === 1 ? 1 : 0;
    }
    const r = row.status === 'pendiente'
      ? await this.db.query("UPDATE cripto_paper SET status = 'abierta', price_in = $1, at_in = $2, decided_at = $3, usd = $4, contra = $5, version = $6 WHERE id = $7 AND status = 'pendiente' RETURNING id", [price, now, now, size, contra, ver, id])
      : await this.db.query("UPDATE cripto_paper SET status = 'cerrada', price_out = $1, at_out = $2, decided_at = $3 WHERE id = $4 AND status = 'cierre_pendiente' RETURNING id", [price, now, now, id]);
    if (r.length && row.status === 'pendiente') await this.fuseLink(fuseId, id);
    if (r.length) { if (row.status === 'pendiente') await this.quoteIn(id, row.mint, Number((await this.db.query<{ usd: number }>('SELECT usd FROM cripto_paper WHERE id = $1', [id]))[0]?.usd ?? 0)); else await this.quoteOut(id); }
    if (r.length) this.showPaper(row.status === 'pendiente' ? `Aprobaste la #${id}: quedó abierta en papel con ${size} USD a ${price.toPrecision(3)} USD.` : `Cerraste la #${id} en papel a ${price.toPrecision(3)} USD.`);
    return r.length ? { ok: true, price } : { ok: false, error: 'ya se decidió' };
  }
  /** Tras una decisión de Javier en el panel: el panel «Posiciones en papel» aparece en la página del avatar si está abierta. Nunca falla. */
  private showPaper(event: string) { void this.paperPanel().then((p) => emitPaperPanel({ ...p, event }), (e) => this.log.warn(`panel de papel: ${(e as Error).message}`)); }

  /** Posiciones con su ganancia o pérdida en papel (precio actual para las abiertas; si GeckoTerminal no responde, sin cifra). */
  async paperList() {
    if (!this.db) return [];
    const rows = await this.db.query<{ id: number; at: string; mint: string; name: string; symbol: string; usd: number; status: string; via: string; price_in: number | null; at_in: string; price_out: number | null; at_out: string; origin: string; exit_reason: string; alerts: string; q_tokens: string; q_in_usd: number | null; q_in_impact: number | null; q_out_usd: number | null; q_out_impact: number | null; q_note: string }>(
      'SELECT id, at, mint, name, symbol, usd, status, via, price_in, at_in, price_out, at_out, origin, exit_reason, alerts, q_tokens, q_in_usd, q_in_impact, q_out_usd, q_out_impact, q_note, strategy, version FROM cripto_paper WHERE business = $1 ORDER BY id DESC LIMIT 200', [this.cfg.businessId]);
    const now = new Map<string, number | null>();
    for (const m of new Set(rows.filter((r) => r.status === 'abierta' || r.status === 'cierre_pendiente').map((r) => r.mint))) { try { now.set(m, (await this.gecko.snapshot(m))?.priceUsd ?? null); } catch { now.set(m, null); } }
    return rows.map((r) => ({ ...r, name: r.name || `${r.mint.slice(0, 6)}…`, priceNow: now.get(r.mint) ?? null,
      pnl: r.status === 'cerrada' ? paperPnl(Number(r.usd), r.price_in, r.price_out) : r.status === 'abierta' || r.status === 'cierre_pendiente' ? paperPnl(Number(r.usd), r.price_in, now.get(r.mint) ?? null) : null }));
  }

  // ---- X1 escucha y X2 papel automático (aprobados el 2026-12-18) ----
  private ticking = false; private round = 0; private lastSlowWatch = 0; private fastBusy = false;
  /** Últimas vueltas de la vigilancia rápida (para el estado): cuándo, cuántas posiciones y cuánto tardó. */
  private fastStats = { at: '', positions: 0, ms: 0, rounds: 0, errors: 0 };
  private misses = new Map<number, number>();
  private today = { key: '', rounds: 0, pools: 0, passed: 0, filtered: 0, analyzed: 0, opened: 0, closed: 0, lights: {} as Record<string, number> };
  private lastRound = ''; private lastError = '';
  /**
   * Vueltas del día y el desglose de la ÚLTIMA vuelta. Van a `meta` para que un despliegue no los borre (antes todo el
   * «hoy» vivía en memoria: tras desplegar decía «0 analizados» aunque hubiera analizado). El día es el del negocio.
   */
  private rounds: { day: string; n: number; last: ListenRound | null } = { day: '', n: 0, last: null };
  private roundsLoaded = false;
  private localDay(at = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: this.cfg.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at); }
  /** La medianoche de hoy en la hora del negocio, como instante ISO (para contar «hoy» en la base). */
  private dayStart(at = new Date()): string {
    const [h, m, s] = new Intl.DateTimeFormat('en-GB', { timeZone: this.cfg.timezone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(at).split(':').map(Number);
    return new Date(Math.floor(at.getTime() / 1000) * 1000 - ((h * 60 + m) * 60 + s) * 1000).toISOString();
  }
  private get roundsKey() { return `cripto_escucha_vueltas:${this.cfg.businessId}`; }
  private async loadRounds() {
    if (this.roundsLoaded || !this.db) return; this.roundsLoaded = true;
    try { const v = JSON.parse((await this.db.query<{ value: string }>('SELECT value FROM meta WHERE key = $1', [this.roundsKey]))[0]?.value ?? 'null'); if (v && typeof v.day === 'string' && Number.isFinite(v.n)) this.rounds = { day: v.day, n: Number(v.n), last: v.last ?? null }; } catch { /* sin dato guardado: empieza en cero */ }
  }
  private async saveRound(r: ListenRound) {
    const day = this.localDay(new Date(r.at));
    this.rounds = { day, n: (this.rounds.day === day ? this.rounds.n : 0) + 1, last: r };
    try { await this.db?.query('INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [this.roundsKey, JSON.stringify(this.rounds)]); } catch { /* el conteo no puede tumbar la escucha */ }
  }

  private quiet(at = new Date()): boolean {
    const [from, to] = this.cfg.noticesQuiet; if (from === to) return false;
    const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: this.cfg.timezone, hour: '2-digit', hourCycle: 'h23' }).format(at));
    return from < to ? h >= from && h < to : h >= from || h < to;
  }
  /** Aviso: al centro de avisos (placa, resumen) siempre; a Telegram solo fuera del horario silencioso. */
  private tell(text: string, n: NoticeInput) { emitNotice(n); if (this.alerts && !this.quiet()) void this.alerts.send(text); }
  private async paused(): Promise<boolean> { if (!this.db) return true; try { return (await this.db.query<{ value: string }>('SELECT value FROM meta WHERE key = $1', ['cripto_escucha_pausa']))[0]?.value === '1'; } catch { return false; } }
  async setPaused(on: boolean) { if (!this.db) return; await this.db.query('INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', ['cripto_escucha_pausa', on ? '1' : '0']); }
  private count(k: 'rounds' | 'pools' | 'passed' | 'filtered' | 'analyzed' | 'opened' | 'closed', n = 1) {
    const key = new Date().toISOString().slice(0, 10);
    if (this.today.key !== key) this.today = { key, rounds: 0, pools: 0, passed: 0, filtered: 0, analyzed: 0, opened: 0, closed: 0, lights: {} };
    this.today[k] += n;
  }

  /** Una vuelta: primero las posiciones abiertas (cierres y vigilancia), luego, si hay escucha, los tokens nuevos. Nunca dos a la vez. */
  async tick(now = Date.now()): Promise<void> {
    if (!this.enabled || !this.db || this.ticking) return;
    this.ticking = true;
    try {
      // La vigilancia lenta (GeckoTerminal: liquidez, creador, pool desaparecido) va cada 5 min; las salidas por precio las
      // lleva la rápida (fastWatch, Jupiter). Sin la rápida, la lenta corre en cada vuelta como antes.
      const fast = this.cfg.criptoWatchS > 0 && this.cfg.criptoQuotes;
      if (!fast || now - this.lastSlowWatch >= 5 * 60_000 - 1000) { this.lastSlowWatch = now; await this.watchOpen(now); }
      await this.ladderTick(new Date(now)).catch((e) => this.log.warn(`escalera: ${(e as Error).message}`));
      if (this.cfg.criptoListen && !this.killed && !(await this.stopPaused()) && !(await this.paused())) await this.listen(now); // en pausa o con KILL no se gasta en análisis nuevos
      this.lastError = '';
    } catch (e) { this.lastError = (e as Error).message.slice(0, 200); this.log.warn(`escucha: ${this.lastError}`); }
    finally { this.ticking = false; this.lastRound = new Date(now).toISOString(); }
  }

  /** X1: tendencias de Solana → filtro sin gastar → ficha del token → comité (uno por vuelta, tope diario aparte). */
  async listen(now = Date.now()): Promise<{ analyzed?: Analysis; checked: number }> {
    if (!this.db) return { checked: 0 };
    if (this.cfg.criptoListenPerDay <= 0 || (this.autoDay.key === new Date(now).toISOString().slice(0, 10) && this.autoDay.n >= this.cfg.criptoListenPerDay)) return { checked: 0 };
    if (this.gecko.room() < 4) return { checked: 0 };
    this.count('rounds');
    await this.loadRounds();
    const pools = readPools(await this.gecko.trending(this.round++ % 2 ? '6h' : '1h'), now);
    this.count('pools', pools.length);
    const round: ListenRound = { at: new Date(now).toISOString(), list: pools.length, seen: 0, pre: {}, checked: 0, filtered: 0, analyzed: 0, waiting: 0 };
    try { return await this.listenRound(pools, round, now); } finally { await this.saveRound(round); }
  }
  private async listenRound(pools: PoolLite[], round: ListenRound, now: number): Promise<{ analyzed?: Analysis; checked: number }> {
    if (!this.db) return { checked: 0 };
    const seen = seenSet(await this.db.query<{ mint: string; stage: string; at: string; reason: string }>('SELECT mint, stage, at, reason FROM cripto_seen WHERE business = $1 AND at >= $2 LIMIT 5000',
      [this.cfg.businessId, new Date(now - 7 * 86_400_000).toISOString()]), now);
    // Cada pool de la lista: ya visto (no se repite), fuera por el primer filtro (con su motivo) o candidato de esta vuelta.
    const fresh: PoolLite[] = [];
    for (const p of pools) {
      if (seen.has(p.mint)) { round.seen++; continue; }
      const why = prefilter(p, this.cfg.criptoListenRules);
      if (why) round.pre[why] = (round.pre[why] ?? 0) + 1; else fresh.push(p);
    }
    round.waiting = fresh.length;
    let checked = 0;
    for (const p of fresh) {
      if (checked >= 2 || this.gecko.room() < 2) break;
      checked++; round.checked++; round.waiting--;
      const snap = await this.gecko.snapshot(p.mint);
      const why = tokenFilter(snap, this.cfg.criptoListenRules);
      // Un dato que falta no es un riesgo visto: queda «sin dato» y se vuelve a mirar en una hora (hasta 3 veces al día).
      if (why) { this.count('filtered'); round.filtered++; await this.db.query('INSERT INTO cripto_seen (business, mint, at, name, stage, reason) VALUES ($1, $2, $3, $4, $5, $6)', [this.cfg.businessId, p.mint, new Date(now).toISOString(), snap?.name ?? p.name, missingData(why) ? 'sin_dato' : 'filtrado', why]); continue; }
      this.count('passed');
      const a = await this.analyze(p.mint, undefined, { auto: true });
      this.count('analyzed'); round.analyzed++; this.today.lights[a.verdict.light] = (this.today.lights[a.verdict.light] ?? 0) + 1;
      await this.db.query("INSERT INTO cripto_seen (business, mint, at, name, stage, reason, analysis_id) VALUES ($1, $2, $3, $4, 'analizado', $5, $6)", [this.cfg.businessId, p.mint, new Date(now).toISOString(), a.evidence.gecko?.name ?? p.name, a.verdict.light, a.row ?? null]);
      await this.afterListen(a);
      return { analyzed: a, checked };
    }
    return { checked };
  }

  /** Verde o amarillo: se avisa. Verde, con papel automático: se abre una posición en papel. Rojo: solo queda en la bitácora. */
  private async afterListen(a: Analysis) {
    const g = a.evidence.gecko, name = g?.name || `${a.mint.slice(0, 6)}…`, light = a.verdict.light;
    if (light !== 'verde' && light !== 'amarillo') return;
    let opened = '';
    if (light === 'verde' && this.cfg.criptoPaperAuto) opened = await this.openAuto(a);
    const link = g?.pool ? ` https://www.geckoterminal.com/solana/pools/${g.pool}` : '';
    this.tell(`🔎 Escucha cripto: ${name} salió ${light.toUpperCase()} en riesgo de rug (${BY_TEXT[a.verdict.by]}). Es una señal de riesgo, no una recomendación.${opened ? ` ${opened}` : ''}
${a.mint}${link}`,
      { source: 'cripto', title: `Escucha: ${light}`, body: name, word: light === 'verde' ? 'Verde' : 'Ámbar', tone: light === 'verde' ? 'ok' : 'warn', untrusted: true, ref: { kind: 'cripto', id: a.row ?? a.id } });
  }

  /** X2: posición en papel abierta sola (tamaño fijo, tope de abiertas). Devuelve qué pasó, para el aviso. */
  async openAuto(a: Analysis): Promise<string> {
    if (!this.db) return '';
    const g = a.evidence.gecko;
    if (!g?.priceUsd) return 'No se abrió en papel: no hay precio.';
    const versions = await this.activeTrials();
    if (!versions.length) return 'No se abrió en papel: no hay ninguna versión de la estrategia activa.';
    const open = await this.db.query<{ mint: string; version: number }>("SELECT mint, version FROM cripto_paper WHERE business = $1 AND status = 'abierta' AND origin = 'auto' AND strategy = $2", [this.cfg.businessId, DEFAULT_STRATEGY]);
    const out: string[] = [];
    // Cada versión activa corre en papel junto a las demás, con su propia cuenta: así se comparan con los mismos tokens.
    for (const t of versions) {
      const tag = versions.length > 1 ? `v${t.version}: ` : '';
      if (open.some((x) => x.mint === a.mint && Number(x.version) === t.version)) { out.push(`${tag}Ya tenía una posición en papel abierta.`); continue; }
      const real = t.ladder.mode === 'real' && !this.killed; // en real, el ticket va al tamaño del escalón
      // El fusible va DESPUÉS del comité y de Jev: decide si se abre y de qué tamaño. Nada que diga un modelo cambia la talla.
      const f = await this.fuseGate({ mint: a.mint, name: g.name ?? '', light: a.verdict.light, liquidityUsd: g.liquidityUsd, priceUsd: g.priceUsd, pool: g.pool, strategy: t.strategy, version: t.version, scale: real ? t.ladder.level / 100 : undefined });
      if (f.verdict !== 'PASS') { out.push(`${tag}No se abrió en papel: el fusible lo bloqueó (${f.reason}).`); continue; }
      const size = f.size_usd, now = new Date().toISOString();
      const ins = await this.db.query<{ id: number }>("INSERT INTO cripto_paper (business, at, mint, name, symbol, usd, status, via, analysis_id, price_in, at_in, decided_at, origin, liq_in, dev_in, strategy, version, is_real, level) VALUES ($1, $2, $3, $4, $5, $6, 'abierta', 'escucha', $7, $8, $9, $10, 'auto', $11, $12, $13, $14, $15, $16) RETURNING id",
        [this.cfg.businessId, now, a.mint, (g.name ?? '').slice(0, 60), (g.symbol ?? '').slice(0, 20), size, a.row ?? null, g.priceUsd, now, now, g.liquidityUsd ?? null, g.developerHolding ?? null, t.strategy, t.version, real ? 1 : 0, real ? t.ladder.level : 0]);
      if (ins[0]?.id) { await this.fuseLink(f.logId, ins[0].id); await this.quoteIn(ins[0].id, a.mint, size); }
      this.count('opened'); this.usage?.add('cripto_papel_auto');
      if (real && ins[0]?.id) { // minijavi no ejecuta: avisa el ticket para que Javier lo opere a mano
        const px = (n: number) => Number(n.toPrecision(4));
        this.usage?.add('cripto_tickets_reales');
        this.tell(`🎟️ TICKET REAL para operar A MANO (${t.strategy} v${t.version}, escalón ${t.ladder.level} %): ${g.name || a.mint.slice(0, 6)} · ${size} USD · entrada cerca de ${px(g.priceUsd)} · stop ${px(g.priceUsd * (1 - t.exit.stopPct / 100))} (−${t.exit.stopPct} %) · ganancia ${px(g.priceUsd * (1 + t.exit.takePct / 100))} (+${t.exit.takePct} %) · plazo ${t.exit.hours} h. Token: https://solscan.io/token/${a.mint} — minijavi NO lo ejecuta; lleva la cuenta con la posición en papel #${ins[0].id}.`,
          { source: 'cripto', title: `Ticket real: ${g.name || 'token'}`, body: `${size} USD · escalón ${t.ladder.level} % · opéralo a mano`, word: 'Ticket', tone: 'warn', untrusted: true, ref: { kind: 'cripto_papel', id: ins[0].id } });
        out.push(`${tag}TICKET REAL anunciado (${size} USD, escalón ${t.ladder.level} %): lo opera Javier a mano.`);
      }
      out.push(`${tag}Abrí en PAPEL ${size} USD a ${g.priceUsd} (talla del fusible; se cierra sola con −${t.exit.stopPct} %, +${t.exit.takePct} % o a las ${t.exit.hours} h).`);
    }
    return out.join(' ');
  }

  /** Posiciones abiertas: las automáticas se cierran solas por reglas; en todas se avisa una vez si cae la liquidez o vende el creador. */
  async watchOpen(now = Date.now()): Promise<number> {
    if (!this.db) return 0;
    const rows = await this.db.query<{ id: number; mint: string; name: string; usd: number; status: string; origin: string; price_in: number | null; at_in: string; liq_in: number | null; dev_in: number | null; alerts: string; strategy: string; version: number }>(
      "SELECT id, mint, name, usd, status, origin, price_in, at_in, liq_in, dev_in, alerts, strategy, version FROM cripto_paper WHERE business = $1 AND status IN ('abierta', 'cierre_pendiente') ORDER BY id LIMIT 20", [this.cfg.businessId]);
    let done = 0;
    for (const p of rows) {
      if (this.gecko.room() < 2) break;
      const auto = p.origin === 'auto' && p.status === 'abierta';
      let snap: TokenSnapshot | null; try { snap = await this.gecko.snapshot(p.mint); } catch { break; }
      done++;
      if (!snap || snap.priceUsd === undefined) {
        const n = (this.misses.get(p.id) ?? 0) + 1; this.misses.set(p.id, n);
        if (auto && n >= 2 && p.price_in) await this.closeAuto(p, 0, 'desaparecio');
        continue;
      }
      this.misses.delete(p.id);
      if (auto && p.price_in) { const why = exitFor(Number(p.price_in), snap.priceUsd, p.at_in, { ...this.cfg.criptoPaperRules, ...(await this.rulesOf(p.strategy, p.version)) }, now); if (why) { await this.closeAuto(p, snap.priceUsd, why); continue; } }
      const had = new Set(String(p.alerts || '').split(',').filter(Boolean));
      const fresh = watchAlerts({ liq_in: p.liq_in, dev_in: p.dev_in, price_in: p.price_in, auto }, snap).filter((x) => !had.has(x.key));
      if (!fresh.length) continue;
      await this.db.query('UPDATE cripto_paper SET alerts = $1 WHERE id = $2', [[...had, ...fresh.map((x) => x.key)].join(','), p.id]);
      const name = p.name || `${p.mint.slice(0, 6)}…`;
      this.tell(`👀 Posición en papel #${p.id} (${name}): ${fresh.map((x) => x.text).join('; ')}.${auto ? '' : ' Es tuya: no se cierra sola.'}`,
        { source: 'cripto', title: `Papel #${p.id}: ojo`, body: `${name}: ${fresh[0].text}`, word: 'Ojo', tone: 'warn', untrusted: true, ref: { kind: 'cripto_papel', id: p.id } });
    }
    return done;
  }

  /**
   * Vigilancia RÁPIDA de salidas (V1, 2026-12-20): cada CRIPTO_VIGILAR_S segundos pide a Jupiter cuánto llegaría de verdad
   * vendiendo cada posición automática abierta, y la cierra en cuanto ese valor toca −stop % o +take % del monto, o se
   * cumple el tiempo. Es cotización en vivo (no el precio de GeckoTerminal, que va con ~1 min de retraso). Nunca dos a la vez.
   */
  async fastWatch(now = Date.now()): Promise<number> {
    if (!this.enabled || !this.db || !this.cfg.criptoQuotes || this.fastBusy) return 0;
    this.fastBusy = true; const t0 = Date.now(); let done = 0;
    try {
      const rows = await this.db.query<{ id: number; mint: string; name: string; usd: number; price_in: number | null; at_in: string; q_tokens: string; q_in_usd: number | null; strategy: string; version: number }>(
        "SELECT id, mint, name, usd, price_in, at_in, q_tokens, q_in_usd, strategy, version FROM cripto_paper WHERE business = $1 AND status = 'abierta' AND origin = 'auto' AND q_tokens <> '' ORDER BY id LIMIT 10", [this.cfg.businessId]);
      if (!rows.length || this.jupiter.room() < rows.length) return 0;
      const rules = new Map<string, ExitRules>(); for (const p of rows) { const k = `${p.strategy}@${p.version}`; if (!rules.has(k)) rules.set(k, await this.rulesOf(p.strategy, p.version)); }
      await Promise.all(rows.map(async (p) => {
        const r = rules.get(`${p.strategy}@${p.version}`)!;
        let q; try { q = await this.jupiter.sell(p.mint, p.q_tokens); } catch { this.fastStats.errors++; return; } // sin cotización: la vigilancia lenta sigue ahí
        done++;
        const usd = Number(p.usd), pct = ((q.usd - usd) / usd) * 100;
        const why: ExitReason = pct <= -r.stopPct ? 'perdida' : pct >= r.takePct ? 'ganancia' : now - Date.parse(p.at_in) >= r.hours * 3_600_000 ? 'tiempo' : '';
        if (!why) return;
        // Precio de salida del papel: el de entrada movido lo mismo que el valor de mercado de los tokens (o, sin ese dato, lo recibido).
        const ratio = q.inUsd && p.q_in_usd ? q.inUsd / Number(p.q_in_usd) : q.usd / usd;
        await this.closeAuto(p, Number(p.price_in ?? 0) * ratio, why, { usd: q.usd, impact: q.priceImpact });
      }));
      this.fastStats = { at: new Date(now).toISOString(), positions: rows.length, ms: Date.now() - t0, rounds: this.fastStats.rounds + 1, errors: this.fastStats.errors };
    } catch (e) { this.log.warn(`vigilancia rápida: ${(e as Error).message}`); }
    finally { this.fastBusy = false; }
    return done;
  }

  private async closeAuto(p: { id: number; mint: string; name: string; usd: number; price_in: number | null }, price: number, why: Exclude<ExitReason, ''>, live?: { usd: number; impact?: number }) {
    if (!this.db) return;
    const now = new Date().toISOString();
    const r = await this.db.query("UPDATE cripto_paper SET status = 'cerrada', price_out = $1, at_out = $2, decided_at = $3, exit_reason = $4 WHERE id = $5 AND status = 'abierta' AND origin = 'auto' RETURNING id", [price, now, now, why, p.id]);
    if (!r.length) return;
    if (live) await this.db.query('UPDATE cripto_paper SET q_out_usd = $1, q_out_impact = $2 WHERE id = $3', [live.usd, live.impact ?? null, p.id]); // ya viene de la cotización que disparó el cierre
    else await this.quoteOut(p.id);
    this.misses.delete(p.id); this.count('closed');
    const pnl = paperPnl(Number(p.usd), p.price_in, price), name = p.name || `${p.mint.slice(0, 6)}…`;
    if ((await this.db.query<{ is_real: number }>('SELECT is_real FROM cripto_paper WHERE id = $1', [p.id]))[0]?.is_real) void this.alerts?.send(`🎟️ CIERRA A MANO el ticket real de ${name} (papel #${p.id}): ${EXIT_TEXT[why]}. minijavi no ejecuta nada.`);
    const real = (await this.db.query<{ q_out_usd: number | null }>('SELECT q_out_usd FROM cripto_paper WHERE id = $1', [p.id]))[0]?.q_out_usd;
    const realTxt = real !== null && real !== undefined ? `; con la cotización real de Jupiter habrían llegado ${Number(real).toFixed(2)} USD (${(Number(real) - Number(p.usd) >= 0 ? '+' : '')}${(Number(real) - Number(p.usd)).toFixed(2)})` : '';
    const res = (pnl ? `${pnl.pnl >= 0 ? 'ganó' : 'perdió'} ${Math.abs(pnl.pnl)} USD (${pnl.pct} %) en papel` : 'sin cifra') + realTxt;
    this.tell(`📄 Cerré en papel la posición #${p.id} (${name}): ${EXIT_TEXT[why]}; ${res}.`,
      { source: 'cripto', title: `Papel #${p.id} cerrada`, body: `${name}: ${res}`, word: pnl && pnl.pnl >= 0 ? 'Gana' : 'Pierde', tone: pnl && pnl.pnl >= 0 ? 'ok' : 'bad', untrusted: true, ref: { kind: 'cripto_papel', id: p.id } });
  }

  /** Cómo va el papel automático (desde la primera) y si ya cumple la condición aprobada para pensar en dinero real. */
  async autoStats(): Promise<PaperStats> {
    if (!this.db) return paperStats([], this.cfg.criptoReadyTrades);
    const rows = await this.db.query<{ status: string; usd: number; price_in: number | null; price_out: number | null; exit_reason: string; q_out_usd: number | null }>(
      "SELECT status, usd, price_in, price_out, exit_reason, q_out_usd FROM cripto_paper WHERE business = $1 AND origin = 'auto' ORDER BY id LIMIT 5000", [this.cfg.businessId]);
    return paperStats(rows, this.cfg.criptoReadyTrades);
  }

  async listenStatus() {
    const recent = this.db ? await this.db.query<{ at: string; mint: string; name: string; stage: string; reason: string; analysis_id: number | null }>(
      'SELECT at, mint, name, stage, reason, analysis_id FROM cripto_seen WHERE business = $1 ORDER BY at DESC, id DESC LIMIT 15', [this.cfg.businessId]) : [];
    // «Hoy» sale de la base (día del negocio), no de la memoria: sobrevive a los despliegues.
    await this.loadRounds();
    const day = this.localDay(), since = this.dayStart();
    const seenToday = this.db ? await this.db.query<{ stage: string; reason: string }>('SELECT stage, reason FROM cripto_seen WHERE business = $1 AND at >= $2 LIMIT 2000', [this.cfg.businessId, since]) : [];
    const paperToday = this.db ? await this.db.query<{ at_in: string | null; at_out: string | null; status: string }>("SELECT at_in, at_out, status FROM cripto_paper WHERE business = $1 AND origin = 'auto' AND (at_in >= $2 OR at_out >= $3) LIMIT 500", [this.cfg.businessId, since, since]) : [];
    const lights: Record<string, number> = {}, why: Record<string, number> = {};
    for (const r of seenToday) { if (r.stage === 'analizado') lights[r.reason] = (lights[r.reason] ?? 0) + 1; else { const k = r.stage === 'sin_dato' ? `dato faltante en GeckoTerminal (se reintenta hasta ${RETRY_MAX} veces)` : filterBucket(r.reason); why[k] = (why[k] ?? 0) + 1; } }
    const today = { key: day, rounds: this.rounds.day === day ? this.rounds.n : 0, pools: this.today.pools, passed: this.today.passed,
      filtered: seenToday.filter((r) => r.stage !== 'analizado').length, analyzed: seenToday.filter((r) => r.stage === 'analizado').length,
      opened: paperToday.filter((x) => !!x.at_in && x.at_in >= since).length, closed: paperToday.filter((x) => x.status === 'cerrada' && !!x.at_out && x.at_out >= since).length,
      lights, why, last: this.rounds.last, capped: this.autoDay.key === new Date().toISOString().slice(0, 10) && this.autoDay.n >= this.cfg.criptoListenPerDay };
    return { on: this.cfg.criptoListen, paused: await this.paused(), paperAuto: this.cfg.criptoPaperAuto, everyMin: this.cfg.criptoListenMin, perDay: this.cfg.criptoListenPerDay,
      rules: this.cfg.criptoListenRules, paperRules: this.cfg.criptoPaperRules, today,
      lastRound: this.lastRound, lastError: this.lastError, recent, paper: await this.autoStats(), fast: { everyS: this.cfg.criptoWatchS > 0 && this.cfg.criptoQuotes ? this.cfg.criptoWatchS : 0, ...this.fastStats } };
  }

  /** Para el resumen de la mañana: lo que encontró la escucha y lo que pasó en el papel automático desde `since`. */
  async morning(since: string): Promise<{ found: number; names: string[]; opened: number; closed: number; net: number; open: { id: number; name: string; auto: boolean; pct?: number; pnl?: number }[] } | undefined> {
    if (!this.enabled || !this.db) return undefined;
    const found = await this.db.query<{ name: string; reason: string }>("SELECT name, reason FROM cripto_seen WHERE business = $1 AND stage = 'analizado' AND reason IN ('verde', 'amarillo') AND at >= $2 ORDER BY id DESC LIMIT 20", [this.cfg.businessId, since]);
    const paper = await this.db.query<{ at_in: string; at_out: string; status: string; usd: number; price_in: number | null; price_out: number | null }>("SELECT at_in, at_out, status, usd, price_in, price_out FROM cripto_paper WHERE business = $1 AND origin = 'auto' AND (at_in >= $2 OR at_out >= $3)", [this.cfg.businessId, since, since]);
    const closed = paper.filter((x) => x.status === 'cerrada' && x.at_out >= since);
    const net = Math.round(closed.reduce((t, x) => t + (paperPnl(Number(x.usd), x.price_in, x.price_out)?.pnl ?? 0), 0) * 100) / 100;
    const open = (await this.paperList()).filter((p) => p.status === 'abierta' || p.status === 'cierre_pendiente').slice(0, 6)
      .map((p) => ({ id: p.id, name: p.name, auto: p.origin === 'auto', pct: p.pnl?.pct, pnl: p.pnl?.pnl }));
    const out = { found: found.length, names: found.slice(0, 3).map((f) => `${f.name} (${f.reason})`), opened: paper.filter((x) => x.at_in >= since).length, closed: closed.length, net, open };
    return out.found || out.opened || out.closed || out.open.length ? out : undefined;
  }

  listenText(st: Awaited<ReturnType<CriptoService['listenStatus']>>): string {
    const t = st.today, p = st.paper;
    const state = !st.on ? 'La escucha está apagada (CRIPTO_ESCUCHA=0).' : st.paused ? 'La escucha está EN PAUSA.' : `La escucha está encendida: mira cada ${st.everyMin} min, hasta ${st.perDay} análisis al día.`;
    const lights = Object.entries(t.lights).map(([k, v]) => `${v} ${k}`).join(', ');
    const whys = Object.entries(t.why).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} por ${k}`).join(', ');
    const today = `Hoy: ${t.rounds} vueltas, ${t.filtered} descartados al revisar su ficha${whys ? ` (${whys})` : ''}, ${t.analyzed} analizados${lights ? ` (${lights})` : ''}, ${t.opened} abiertas y ${t.closed} cerradas en papel.${t.capped ? ' Ya se llegó al tope de análisis de hoy: no analiza más hasta mañana.' : ''} ${roundText(t.last, this.cfg.timezone)}`;
    const paper = p.closed || p.open
      ? `Papel automático: ${p.open} abiertas, ${p.closed} cerradas, ganancia neta en papel ${p.net} USD${p.realCount ? ` (con cotizaciones reales de Jupiter: ${p.realNet} USD en ${p.realCount})` : ''}, ${p.winRate ?? 0} % con ganancia, peor racha ${p.worstStreak} pérdidas seguidas. ${p.ready ? `Ya cumple la condición acordada (${p.need} cerradas con ganancia neta positiva): se puede conversar la etapa de dinero real, que necesita su propio plan.` : `Condición para pensar en dinero real: ${p.need} cerradas con ganancia neta positiva (van ${p.closed}).`}`
      : 'Papel automático: todavía ninguna posición.';
    return `${state} ${today} ${paper}`;
  }

  /**
   * X3a: cotización REAL de Jupiter al abrir (cuántos tokens daría la compra con USDC y cuánto valen) y al cerrar (cuántos
   * dólares llegarían de verdad vendiéndolos). Solo cotiza: no hay transacción ni dinero. Si falla, queda el motivo y la
   * posición sigue con el precio público de siempre. Nunca lanza.
   */
  private async quoteIn(id: number, mint: string, usd: number) {
    if (!this.cfg.criptoQuotes || !this.db) return;
    try { const q = await this.jupiter.buy(mint, usd); await this.db.query("UPDATE cripto_paper SET q_tokens = $1, q_in_usd = $2, q_in_impact = $3, q_note = '' WHERE id = $4", [q.outAmount, q.outUsd ?? null, q.priceImpact ?? null, id]); this.usage?.add('cripto_cotizaciones'); }
    catch (e) { await this.db.query('UPDATE cripto_paper SET q_note = $1 WHERE id = $2', [`compra: ${(e as Error).message}`.slice(0, 200), id]).catch(() => undefined); }
  }
  private async quoteOut(id: number) {
    if (!this.cfg.criptoQuotes || !this.db) return;
    const row = (await this.db.query<{ mint: string; q_tokens: string }>('SELECT mint, q_tokens FROM cripto_paper WHERE id = $1', [id]))[0];
    if (!row?.q_tokens) return;
    try { const q = await this.jupiter.sell(row.mint, row.q_tokens); await this.db.query('UPDATE cripto_paper SET q_out_usd = $1, q_out_impact = $2 WHERE id = $3', [q.usd, q.priceImpact ?? null, id]); this.usage?.add('cripto_cotizaciones'); }
    catch (e) { await this.db.query('UPDATE cripto_paper SET q_note = $1 WHERE id = $2', [`venta: ${(e as Error).message}`.slice(0, 200), id]).catch(() => undefined); }
  }
  /** «Si vendieras ahora»: dólares reales por los tokens de una posición abierta (para el panel). */
  private async sellNow(mint: string, raw: string): Promise<number | undefined> {
    if (!this.cfg.criptoQuotes || !raw) return undefined;
    try { return (await this.jupiter.sell(mint, raw)).usd; } catch { return undefined; }
  }

  /**
   * Panel «Posiciones en papel» para la pantalla: resumen, una tarjeta con gráfica por posición abierta (hasta 3 con velas:
   * cada una gasta consultas de GeckoTerminal) y las últimas cerradas. Lo que falla queda sin gráfica: el panel lo dice.
   */
  async paperPanel(list?: Awaited<ReturnType<CriptoService['paperList']>>) {
    const rows = list ?? await this.paperList(), now = Date.now(), tv = await this.trialsView().catch(() => ({ trials: [], errors: [] as string[] }));
    const ruleOf = (p: { strategy?: string; version?: number }): ExitRules => tv.trials.find((t) => t.strategy === (p.strategy ?? DEFAULT_STRATEGY) && t.version === Number(p.version ?? 1))?.exit ?? this.cfg.criptoPaperRules;
    const live = tv.trials.filter((t) => t.status === 'papel'), r: ExitRules = live.length ? live[live.length - 1].exit : this.cfg.criptoPaperRules;
    const open = rows.filter((p) => p.status === 'abierta' || p.status === 'cierre_pendiente').slice(0, 6);
    const closed = rows.filter((p) => p.status === 'cerrada').slice(0, 6);
    const allClosed = rows.filter((p) => p.status === 'cerrada' && p.pnl);
    const net = Math.round(allClosed.reduce((t, p) => t + (p.pnl?.pnl ?? 0), 0) * 100) / 100, wins = allClosed.filter((p) => (p.pnl?.pnl ?? 0) > 0).length;
    const quoted = allClosed.filter((p) => p.q_out_usd !== null && p.q_out_usd !== undefined), realNet = Math.round(quoted.reduce((t, p) => t + Number(p.q_out_usd) - Number(p.usd), 0) * 100) / 100;
    const auto = await this.autoStats();
    const cards = [];
    for (const [i, p] of open.entries()) {
      let candles: number[][] = [], image: string | undefined, why = '', realNow: number | undefined;
      if (i < 3) {
        realNow = await this.sellNow(p.mint, p.q_tokens);
        try {
          const snap = await this.gecko.snapshot(p.mint); image = snap?.image;
          if (snap?.pool) candles = (await this.gecko.since(snap.pool, Date.parse(p.at_in || p.at), now)).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]);
          else why = 'GeckoTerminal no tiene el pool';
        } catch (e) { why = `sin gráfica: ${(e as Error).message}`; }
      } else why = 'sin gráfica (se muestran las tres primeras)';
      const isAuto = p.origin === 'auto', price = p.price_in ? Number(p.price_in) : undefined, pr = ruleOf(p as { strategy?: string; version?: number });
      cards.push({ rule: isAuto ? { stopPct: pr.stopPct, takePct: pr.takePct, hours: pr.hours } : undefined, tag: isAuto ? `${(p as { strategy?: string }).strategy ?? DEFAULT_STRATEGY} v${(p as { version?: number }).version ?? 1}` : '', id: p.id, name: p.name, symbol: p.symbol, image, auto: isAuto, usd: Number(p.usd), status: p.status, priceIn: price, priceNow: p.priceNow ?? undefined, pnl: p.pnl ?? undefined, at: p.at_in || p.at,
        hoursLeft: isAuto && p.at_in ? Math.max(0, Math.round((pr.hours - (now - Date.parse(p.at_in)) / 3_600_000) * 10) / 10) : undefined,
        stop: isAuto && price ? price * (1 - pr.stopPct / 100) : undefined, take: isAuto && price ? price * (1 + pr.takePct / 100) : undefined, candles, why,
        real: { inUsd: p.q_in_usd ?? undefined, inImpact: p.q_in_impact ?? undefined, now: realNow, note: p.q_note || undefined } });
    }
    return { kind: 'papel', title: 'Posiciones en papel', event: '', rules: { stopPct: r.stopPct, takePct: r.takePct, hours: r.hours },
      trials: tv.trials.map((t) => ({ name: `${t.strategy} v${t.version}`, real: t.ladder.mode === 'real' ? t.ladder.level : 0, status: t.status, exit: t.exit, open: t.open, closed: t.judge.closed, verdict: t.judge.verdict, text: t.judge.text })),
      summary: { open: rows.filter((p) => p.status === 'abierta' || p.status === 'cierre_pendiente').length, closed: allClosed.length, net, winRate: allClosed.length ? Math.round((wins / allClosed.length) * 100) : null,
        autoClosed: auto.closed, need: auto.need, ready: auto.ready, autoNet: auto.net, realNet: quoted.length ? realNet : undefined, realCount: quoted.length },
      open: cards, closed: closed.map((p) => ({ id: p.id, name: p.name, auto: p.origin === 'auto', pnl: p.pnl ?? undefined, reason: p.exit_reason, at: p.at_out, real: p.q_out_usd !== null && p.q_out_usd !== undefined ? Math.round((Number(p.q_out_usd) - Number(p.usd)) * 100) / 100 : undefined })),
      note: 'Posiciones EN PAPEL: anotaciones con el precio público, sin dinero ni billetera. No es una recomendación.' };
  }

  // ---- X3b: billetera del bot (la llave está en el firmante, nunca aquí) ----
  walletText(st: any): string {
    const pos = Object.entries(st.positions ?? {}) as [string, any][];
    return `${st.locked ? 'BLOQUEADO por pérdida total. ' : st.off ? `APAGADO${st.offReason ? ` (${st.offReason})` : ''}. ` : 'Encendido. '}Saldo: ${st.sol === null ? 'sin dato' : `${Number(st.sol).toFixed(4)} SOL${st.usd !== undefined ? ` (unos ${st.usd} dólares)` : ''}`}. ` +
      `Posiciones abiertas: ${pos.length ? pos.map(([m, p]) => `${p.name || m.slice(0, 6)} (costó ${p.costUsd} USD)`).join(', ') : 'ninguna'}. Ganancia o pérdida realizada: ${st.net} USD (hoy ${st.today?.net ?? 0}). ` +
      `Topes: ${st.limits?.perTrade} USD por operación, pérdida máxima ${st.limits?.dayLoss} al día y ${st.limits?.totalLoss} en total.`;
  }
  /** Precio del SOL en USD (cotización de Jupiter, memoria de 60 s). Solo para mostrar el saldo en dólares. */
  private solPx = { at: 0, v: 0 };
  private async solUsd(): Promise<number | undefined> {
    if (Date.now() - this.solPx.at < 60_000 && this.solPx.v > 0) return this.solPx.v;
    try { const q = await this.jupiter.quote('So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', '1000000000'); const v = Number(q.outAmount) / 1e6; if (v > 0) { this.solPx = { at: Date.now(), v }; return v; } } catch { /* sin precio: se muestra solo en SOL */ }
    return undefined;
  }
  /** Saldo de la billetera para el resumen: SOL, su valor en USD y si está apagada. Nunca lanza. */
  async walletBrief(): Promise<{ sol: number; usd?: number; off: boolean; locked: boolean; open: number; net: number } | undefined> {
    if (!this.enabled || !this.firmante.configured) return undefined;
    try { const st = await this.firmante.status(); if (st.sol === null || st.sol === undefined) return undefined; const px = await this.solUsd();
      return { sol: Number(st.sol), usd: px ? Math.round(Number(st.sol) * px * 100) / 100 : undefined, off: !!st.off, locked: !!st.locked, open: Object.keys(st.positions ?? {}).length, net: Number(st.net ?? 0) }; }
    catch { return undefined; }
  }
  private testing = false;
  async wallet() {
    if (!this.firmante.configured) return { configured: false };
    try { const st = await this.firmante.status(); const px = st.sol === null || st.sol === undefined ? undefined : await this.solUsd(); return { configured: true, ...st, solUsd: px, usd: px ? Math.round(Number(st.sol) * px * 100) / 100 : undefined, qr: st.address ? await QRCode.toDataURL(`solana:${st.address}`, { margin: 1, width: 220 }) : '' }; }
    catch (e) { return { configured: true, error: (e as Error).message }; }
  }
  /** Acciones desde el panel del dueño. La compra de prueba (1 USD de BONK) compra y vende enseguida para probar todo el camino. */
  async walletAction(accion: string, body: { sol?: number } = {}) {
    const f = this.firmante;
    if (accion === 'apagar') { const r = await f.off('desde el panel', 'panel'); void this.alerts?.send('🛑 Bot cripto APAGADO desde el panel.'); return r; }
    if (accion === 'encender') { const r = await f.on('panel'); void this.alerts?.send('🟢 Bot cripto encendido desde el panel.'); return r; }
    if (accion === 'retirar') { const r = await f.withdraw(body.sol, 'panel'); void this.alerts?.send(`💸 Retiro del bot: ${r.sol} SOL a ${String(r.to).slice(0, 6)}… ${r.ok ? 'confirmado' : 'enviado, sin confirmar aún'}.`); return r; }
    if (accion === 'prueba') {
      const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
      if (this.testing) throw new Error('ya hay una prueba en curso: espera a que termine');
      this.testing = true;
      try {
        const before = Number((await f.status()).sol ?? NaN);
        const b = await f.buy(BONK, 1, 'BONK (prueba)', 'panel-prueba');
        await new Promise((r) => setTimeout(r, 2000));
        const s = await f.sell(BONK, 'panel-prueba');
        // Costo REAL de la ida y vuelta, medido por el saldo (incluye las comisiones de la red, que la cuenta de compra y venta no ve).
        await new Promise((r) => setTimeout(r, 3000));
        const after = Number((await f.status().catch(() => ({ sol: NaN }))).sol ?? NaN), px = await this.solUsd();
        const spent = Number.isFinite(before) && Number.isFinite(after) ? Math.round((before - after) * 1e6) / 1e6 : undefined;
        const spentUsd = spent !== undefined && px ? Math.round(spent * px * 1000) / 1000 : undefined;
        const ms = (x: any) => (x?.ms ? ` en ${(x.ms.total / 1000).toFixed(1)} s` : '');
        void this.alerts?.send(`🧪 Prueba del bot con dinero real: compró 1 USD de BONK${ms(b)} y lo vendió por ${s.receivedUsd} USD${ms(s)}.${spent !== undefined ? ` Costo real de la ida y vuelta, con comisiones de la red: ${spent} SOL${spentUsd !== undefined ? ` (unos ${spentUsd} USD)` : ''}.` : ''}`);
        return { ok: true, buy: b, sell: s, spentSol: spent, spentUsd };
      } finally { this.testing = false; }
    }
    throw new Error('acción no válida');
  }

  /** Junta la evidencia (GeckoTerminal + lecturas del gateway). Nunca lanza: lo que falla queda como "sin dato". */
  async evidence(mint: string): Promise<Evidence> {
    let gecko = null, geckoError: string | undefined;
    try { gecko = await this.gecko.snapshot(mint); } catch (err) { geckoError = (err as Error).message; }
    const gateway: Record<string, GatewayResult> = {};
    if (this.gateway.configured) await Promise.all(EVIDENCE_TOOLS.map(async (t) => { const a = t.args(mint, gecko?.developer); if (a) gateway[t.name] = await this.gateway.call(t.name, a, (this.cfg.criptoGatewayS ?? 6) * 1000); }));
    return buildEvidence(mint, gecko, gateway, geckoError);
  }

  /** Corre el comité. Un mismo token pedido dos veces a la vez comparte el análisis. */
  analyze(mint: string, onStep?: (p: CriptoPanel) => void, opts: { auto?: boolean } = {}): Promise<Analysis> {
    const clean = cleanMint(mint);
    if (!this.enabled) return Promise.reject(new Error('el modo cripto está apagado'));
    if (!clean) return Promise.reject(new Error('no es un mint válido'));
    if (onStep) { const set = this.watchers.get(clean) ?? new Set(); set.add(onStep); this.watchers.set(clean, set); }
    const busy = this.running.get(clean); if (busy) return busy;
    const today = new Date().toISOString().slice(0, 10);
    if (this.day.key !== today) this.day = { key: today, n: 0 };
    if (this.autoDay.key !== today) this.autoDay = { key: today, n: 0 };
    if (opts.auto) { if (this.autoDay.n >= this.cfg.criptoListenPerDay) return Promise.reject(new Error(`ya se hicieron los ${this.cfg.criptoListenPerDay} análisis automáticos de hoy (CRIPTO_ESCUCHA_DIA)`)); }
    else if (this.cfg.criptoPerDay && this.day.n >= this.cfg.criptoPerDay) return Promise.reject(new Error(`ya se hicieron los ${this.cfg.criptoPerDay} análisis de hoy (CRIPTO_ANALISIS_DIA)`));
    const voters = this.voters();
    if (!voters.length) return Promise.reject(new Error('no hay ningún modelo del comité configurado'));
    if (opts.auto) this.autoDay.n++; else this.day.n++;
    const job = (async () => {
      const t0 = Date.now(), members = voters.map((v) => ({ voter: v.id, label: v.label })), done: Ballot[] = [];
      const step = (p: CriptoPanel) => { for (const fn of this.watchers.get(clean) ?? []) { try { fn(p); } catch { /* una pantalla que se cerró */ } } };
      step(buildPanel({ mint: clean, stage: 'datos', members }));
      const e = await this.evidence(clean);
      step(buildPanel({ mint: clean, stage: 'votando', evidence: e, members }));
      const tVote = Date.now(), voteMs = Math.min((this.cfg.criptoVoteS ?? 30) * 1000, Math.max(5000, this.cfg.criptoTimeoutS * 1000 - (tVote - t0)));
      const pending = voters.map((v) => v.ask(e, voteMs).then((b) => { done.push(b); step(buildPanel({ mint: clean, stage: 'votando', evidence: e, members, ballots: done })); return b; }));
      // V2 (2026-12-20): se decide en cuanto el resultado está claro, sin esperar al más lento: un rojo fuerte (piso), dos
      // votos iguales rojo o amarillo, o todos. Con dos VERDES se espera al tercero unos segundos más (CRIPTO_VERDE_ESPERA_S):
      // verde es lo único que abre posiciones y un rojo fuerte del tercero debe poder vetarlo.
      await new Promise<void>((res) => {
        let grace: NodeJS.Timeout | undefined;
        const two = (l: string) => done.filter((b) => b.vote?.light === l).length >= 2;
        const check = () => {
          if (done.length === voters.length || floorHit(done) || two('rojo') || two('amarillo')) { clearTimeout(grace); return res(); }
          if (two('verde') && !grace) grace = setTimeout(res, (this.cfg.criptoGreenWaitS ?? 8) * 1000);
        };
        for (const p of pending) void p.then(check); check();
      });
      const voteSecs = Math.round((Date.now() - tVote) / 100) / 10;
      const ballots: Ballot[] = voters.map((v) => done.find((b) => b.voter === v.id) ?? { voter: v.id, label: v.label, ok: false, abstain: 'no alcanzó a votar antes de la decisión', seconds: Math.round(voteSecs), late: true });
      this.usage?.add('cripto_analisis'); this.usage?.add('cripto_votos', ballots.filter((b) => b.vote).length); this.usage?.add('cripto_abstenciones', ballots.filter((b) => !b.vote).length);
      const verdict = decideLight(ballots, floorHit(ballots) ? undefined : await this.askJev(e, ballots));
      const candles = opts.auto ? {} : await this.candles(e); // la escucha no tiene pantalla: ahorra tres consultas
      const a: Analysis = { id: randomBytes(6).toString('hex'), mint: clean, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), evidence: e, ballots, verdict, text: '', candles };
      a.text = `${ballotsText(e, ballots)}\nDECISIÓN: ${verdict.light.toUpperCase()} (${BY_TEXT[verdict.by]}; ${verdict.reason}).${verdict.review ? ' Queda marcado para que Javier lo revise en el panel.' : ''}`;
      a.row = await this.save(a, opts.auto ? 'escucha' : '');
      this.recent = [a, ...this.recent].slice(0, 30);
      this.log.log(`comité ${clean.slice(0, 6)}…: ${JSON.stringify(tally(ballots))} → ${verdict.light} (${verdict.by}) en ${a.seconds} s (datos ${Math.round((tVote - t0) / 100) / 10} s, votos ${voteSecs} s)`);
      // Los votos que llegan tarde no cambian la decisión, pero quedan en la bitácora para el ranking.
      if (ballots.some((b) => b.late)) void Promise.all(pending).then(async (all) => {
        a.ballots = voters.map((v) => { const real = all.find((b) => b.voter === v.id)!, was = ballots.find((b) => b.voter === v.id)!; return was.late ? { ...real, late: true } : was; });
        if (a.row && this.db) await this.db.query('UPDATE cripto_analyses SET ballots = $1 WHERE id = $2', [JSON.stringify(a.ballots), a.row]);
        const veto = verdict.light !== 'rojo' ? floorHit(a.ballots.filter((b) => b.late)) : undefined;
        if (veto) this.tell(`⚠️ Comité: ${veto.label} votó ROJO fuerte sobre ${e.gecko?.name || clean.slice(0, 6) + '…'} después de que ya se había decidido ${verdict.light}. Revísalo${verdict.light === 'verde' ? ' (si se abrió una posición en papel, mírala)' : ''}.`,
          { source: 'cripto', title: 'Voto tardío en rojo', body: `${e.gecko?.name || clean.slice(0, 6)}: ${veto.label} votó rojo tarde`, word: 'Ojo', tone: 'warn', untrusted: true, ref: { kind: 'cripto', id: a.row ?? 0 } });
      }).catch(() => undefined);
      return a;
    })().finally(() => { this.running.delete(clean); this.watchers.delete(clean); });
    this.running.set(clean, job);
    return job;
  }
}

/** Qué pasó con la lista de tendencias en una vuelta de la escucha. */
export interface ListenRound {
  at: string;
  /** Pools que traía la lista. */
  list: number;
  /** Ya vistos antes (analizados en 7 días, descartados en 24 h o sin dato hace menos de una hora): no se repiten. */
  seen: number;
  /** Fuera por el primer filtro, por motivo. */
  pre: Record<string, number>;
  /** Fichas revisadas en esta vuelta (máximo 2), y de esas cuántas se descartaron o se analizaron. */
  checked: number; filtered: number; analyzed: number;
  /** Candidatos que pasaron el primer filtro y quedaron para la vuelta siguiente. */
  waiting: number;
}

/** Agrupa el motivo de un descarte (trae cifras que cambian) en pocas clases, para contarlos. */
export function filterBucket(reason: string): string {
  const r = reason.toLowerCase();
  if (/emisi[oó]n/.test(r)) return 'autoridad de emisión abierta o sin dato';
  if (/congelar/.test(r)) return 'autoridad de congelar abierta o sin dato';
  if (/10 mayores/.test(r)) return 'los 10 mayores concentran demasiado o sin dato';
  if (/honeypot/.test(r)) return 'marcado como honeypot';
  if (/liquidez/.test(r)) return 'poca liquidez';
  if (/no conoce/.test(r)) return 'sin ficha en GeckoTerminal';
  return reason.slice(0, 60) || 'otro motivo';
}

/** La última vuelta, dicha para una persona. */
export function roundText(r: ListenRound | null | undefined, tz = 'America/Bogota'): string {
  if (!r) return 'Aún no hay ninguna vuelta registrada.';
  const pre = Object.entries(r.pre).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} fuera porque ${k}`).join(', ');
  const hour = new Date(r.at).toLocaleTimeString('es-CO', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const done = r.checked ? `${r.checked} con la ficha revisada (${r.analyzed} analizados, ${r.filtered} descartados)` : 'ninguno nuevo por revisar';
  return `Última vuelta (${hour}): ${r.list} tokens en tendencia: ${r.seen} ya vistos antes${pre ? `, ${pre}` : ''}; ${done}${r.waiting ? `, ${r.waiting} en espera para la vuelta siguiente` : ''}.`;
}
