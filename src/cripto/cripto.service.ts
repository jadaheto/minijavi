import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '../config/config.service';
import { DeepSeekService } from '../llm/deepseek.service';
import { CapableModelService } from '../llm/capable.service';
import { UsageService } from '../usage/usage.service';
import { ToolsService } from '../tools/tools.service';
import { asData } from '../tools/data';
import { askReader } from '../workshop/reviewer';
import { hookArgs } from '../workshop/hooks';
import { MODELS } from '../workshop/workshop.service';
import { assertNoKeys } from './guard';
import { DeskGateway, GatewayResult } from './gateway.client';
import { Gecko } from './gecko.client';
import { cleanMint } from './solana';
import { Ballot, EVIDENCE_TOOLS, Evidence, VoterId, ballotsText, buildEvidence, parseVote, tally, votePrompt } from './committee';

export interface Analysis { id: string; mint: string; at: string; seconds: number; evidence: Evidence; ballots: Ballot[]; text: string }

/**
 * Modo cripto (PumpGrok). Solo dueño, solo lectura, nunca firma ni envía transacciones.
 * Si CRIPTO_ENABLED está encendido y hay variables con nombre de llave, el servidor no arranca (guard.ts).
 * Fase 2: el comité (`analyze`). La decisión con reglas, la bitácora y el panel llegan en las fases siguientes.
 */
@Injectable()
export class CriptoService implements OnModuleInit {
  private readonly log = new Logger('Cripto');
  readonly gateway: DeskGateway;
  readonly gecko: Gecko;
  private recent: Analysis[] = [];
  private running = new Map<string, Promise<Analysis>>();
  private day = { key: '', n: 0 };
  constructor(private readonly cfg: ConfigService, @Optional() private readonly deepseek?: DeepSeekService, @Optional() private readonly capable?: CapableModelService,
    @Optional() private readonly usage?: UsageService, @Optional() private readonly tools?: ToolsService) {
    assertNoKeys(cfg.cripto);
    this.gateway = new DeskGateway(cfg.deskGatewayUrl, cfg.deskGatewayTokens);
    this.gecko = new Gecko(cfg.geckoMinute);
    if (cfg.cripto) this.log.log(`modo cripto encendido; gateway ${this.gateway.configured ? `con ${Object.keys(cfg.deskGatewayTokens).join(', ')}` : 'SIN configurar (solo GeckoTerminal)'}; comité: ${this.voters().map((v) => v.label).join(', ') || 'ninguno'}`);
  }
  get enabled() { return this.cfg.cripto; }

  onModuleInit() {
    if (!this.enabled || !this.tools) return;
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
        if (done) return { text: asData('Comité cripto', `${done.text}\n(Resultado de hace ${Math.round((Date.now() - Date.parse(done.at)) / 60_000)} min.)`), untrusted: true };
        const job = this.analyze(mint);
        if (!ctx.notify) { const a = await job; return { text: asData('Comité cripto', a.text), untrusted: true }; }
        job.then((a) => ctx.notify!({ text: `(Aviso del sistema: terminó el análisis de riesgo que pidió Javier. Cuéntaselo en máximo dos frases; es una señal de riesgo de rug, no una recomendación de compra.)\n${asData('Comité cripto', a.text)}` }),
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
      recent: this.recent.slice(0, 10).map((a) => ({ id: a.id, mint: a.mint, at: a.at, seconds: a.seconds, name: a.evidence.gecko?.name, tally: tally(a.ballots), ballots: a.ballots })) };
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

  /** Junta la evidencia (GeckoTerminal + lecturas del gateway). Nunca lanza: lo que falla queda como "sin dato". */
  async evidence(mint: string): Promise<Evidence> {
    let gecko = null, geckoError: string | undefined;
    try { gecko = await this.gecko.snapshot(mint); } catch (err) { geckoError = (err as Error).message; }
    const gateway: Record<string, GatewayResult> = {};
    if (this.gateway.configured) await Promise.all(EVIDENCE_TOOLS.map(async (t) => { const a = t.args(mint, gecko?.developer); if (a) gateway[t.name] = await this.gateway.call(t.name, a, 25_000); }));
    return buildEvidence(mint, gecko, gateway, geckoError);
  }

  /** Corre el comité. Un mismo token pedido dos veces a la vez comparte el análisis. */
  analyze(mint: string): Promise<Analysis> {
    const clean = cleanMint(mint);
    if (!this.enabled) return Promise.reject(new Error('el modo cripto está apagado'));
    if (!clean) return Promise.reject(new Error('no es un mint válido'));
    const busy = this.running.get(clean); if (busy) return busy;
    const today = new Date().toISOString().slice(0, 10);
    if (this.day.key !== today) this.day = { key: today, n: 0 };
    if (this.cfg.criptoPerDay && this.day.n >= this.cfg.criptoPerDay) return Promise.reject(new Error(`ya se hicieron los ${this.cfg.criptoPerDay} análisis de hoy (CRIPTO_ANALISIS_DIA)`));
    const voters = this.voters();
    if (!voters.length) return Promise.reject(new Error('no hay ningún modelo del comité configurado'));
    this.day.n++;
    const job = (async () => {
      const t0 = Date.now();
      const e = await this.evidence(clean);
      const left = Math.max(20_000, this.cfg.criptoTimeoutS * 1000 - (Date.now() - t0));
      const ballots = await Promise.all(voters.map((v) => v.ask(e, left)));
      this.usage?.add('cripto_analisis'); this.usage?.add('cripto_votos', ballots.filter((b) => b.vote).length); this.usage?.add('cripto_abstenciones', ballots.filter((b) => !b.vote).length);
      const a: Analysis = { id: randomBytes(6).toString('hex'), mint: clean, at: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), evidence: e, ballots, text: ballotsText(e, ballots) };
      this.recent = [a, ...this.recent].slice(0, 30);
      this.log.log(`comité ${clean.slice(0, 6)}…: ${JSON.stringify(tally(ballots))} en ${a.seconds} s`);
      return a;
    })().finally(() => this.running.delete(clean));
    this.running.set(clean, job);
    return job;
  }
}
