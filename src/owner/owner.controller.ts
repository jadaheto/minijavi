import { CriptoService } from '../cripto/cripto.service';
import { ScoringService } from '../scoring/scoring.service';
import { ScoreMarksService } from '../scoring/score-marks.service';
import { Body, Controller, Delete, Get, HttpException, NotFoundException, Param, Patch, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { Optional } from '@nestjs/common';
import { DemoDocsService } from '../demo/demo-docs.service';
import { ConfigService } from '../config/config.service';
import type { Request, Response } from 'express';
import { LeadsService, STATUSES } from '../leads/leads.service';
import { OWNER_COOKIE, OwnerService, isGadget } from './owner.service';
import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import * as QRCode from 'qrcode';
import { WorkshopService } from '../workshop/workshop.service';
import { PATTERN_KEYS, PATTERNS } from '../workshop/selector';
import { UsageService } from '../usage/usage.service';
import { ImagesService } from '../images/images.service';
import { DecisionsService } from '../decisions/decisions.service';
import { Kind, KINDS, QUESTIONS } from '../decisions/questions';
import { SettingsService } from '../settings/settings.service';
import { OptOutService } from '../security/optout.service';
import { CapableModelService } from '../llm/capable.service';
import { ACTION_KINDS, ActionsService } from '../policy/actions.service';
import { ApprovalsService } from '../policy/approvals.service';
import { PolicyService } from '../policy/policy.service';
import { CatalogService } from '../policy/catalog.service';
import { TelegramService } from '../ops/telegram.service';
import { MusicService } from '../music/music.service';
import { AlertsService } from '../ops/alerts.service';
import { OpsService } from '../ops/ops.service';
import { Case, PortfolioService } from '../portfolio/portfolio.service';
import { VisitsService } from '../visits/visits.service';

// Detras del proxy, la ultima direccion de X-Forwarded-For la puso el proxy (las anteriores las puede inventar el cliente).
const ipOf = (req: Request) => String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',').pop()!.trim();
const isHttps = (req: Request) => req.secure || String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https';

/** Registro y administracion de los dispositivos del dueño. La pagina es public/owner.html. */
@Controller('owner')
export class OwnerController {
  constructor(private readonly owner: OwnerService, private readonly leads: LeadsService, private readonly workshop: WorkshopService, private readonly usage: UsageService, private readonly images: ImagesService, private readonly music: MusicService, private readonly alerts: AlertsService, private readonly ops: OpsService, private readonly cfg: ConfigService, private readonly portfolio: PortfolioService, private readonly visits: VisitsService, private readonly decisions: DecisionsService, private readonly settings: SettingsService, private readonly optout: OptOutService, private readonly capable: CapableModelService, private readonly actions: ActionsService, private readonly approvals: ApprovalsService, private readonly telegram: TelegramService, private readonly policy: PolicyService, private readonly catalog: CatalogService, @Optional() private readonly demos?: DemoDocsService, @Optional() private readonly scoring?: ScoringService, @Optional() private readonly marks?: ScoreMarksService, @Optional() private readonly cripto?: CriptoService) {}
  private get followDays() { return this.cfg.followupDays; }

  private cookie(req: Request, value: string, maxAge: number) {
    return `${OWNER_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
  }
  private require(req: Request) {
    const device = this.owner.verify(req.headers.cookie);
    if (!device) throw new HttpException({ error: 'no_autorizado' }, 401);
    return device;
  }

  @Get('status')
  status(@Req() req: Request) {
    const device = this.owner.verify(req.headers.cookie);
    return { enabled: this.owner.enabled, registered: !!device, device: device?.name ?? null };
  }

  @Post('register')
  register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: { secret?: string; name?: string }) {
    const ip = ipOf(req);
    if (!this.owner.enabled) throw new HttpException({ error: 'desactivado' }, 404);
    const wait = this.owner.blockedFor(ip);
    if (wait) throw new HttpException({ error: 'bloqueado', seconds: wait }, 429);
    const out = this.owner.register(String(body?.secret ?? ''), String(body?.name ?? ''), ip);
    if (!out) throw new HttpException({ error: 'clave' }, 401);
    res.setHeader('Set-Cookie', this.cookie(req, out.token, this.owner.maxAgeSeconds));
    return { ok: true, device: out.device.name };
  }

  @Get('devices')
  devices(@Req() req: Request) {
    const me = this.require(req);
    return this.owner.list().map((d) => ({ id: d.id, name: d.name, createdAt: d.createdAt, lastSeen: d.lastSeen, current: d.id === me.id, gadget: isGadget(d.id) }));
  }

  /** Crea el pase de un "Javi de bolsillo". El pase se muestra UNA vez: no se guarda en claro ni se puede volver a pedir. */
  @Post('gadgets')
  gadget(@Req() req: Request, @Body() body: { name?: string }) {
    this.require(req);
    const out = this.owner.issueGadget(String(body?.name ?? '').trim());
    if (!out) throw new HttpException({ error: 'desactivado' }, 404);
    return { ok: true, id: out.device.id, name: out.device.name, token: out.token, expires: out.expires };
  }

  @Delete('devices/:id')
  revoke(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Param('id') id: string) {
    const me = this.require(req);
    const ok = this.owner.revoke(id);
    if (ok && id === me.id) res.setHeader('Set-Cookie', this.cookie(req, '', 0));
    return { ok };
  }

  // ---- consumo por dia de cada proveedor ----
  @Get('usage')
  async usageDays(@Req() req: Request) { this.require(req); return { days: await this.usage.days(30) }; }

  // ---- panel: cifras generales, conversaciones y encargos ----
  @Get('summary')
  async summary(@Req() req: Request) {
    this.require(req);
    const [stats, usage, funnel] = await Promise.all([this.leads.stats(30), this.usage.days(30), this.visits.funnel(30)]);
    const projects = this.workshop.list();
    // Que funciones tienen su clave puesta: sirve para ver de un vistazo por que el avatar dice que no puede hacer algo.
    const features = { 'Taller de programación': this.workshop.enabled, 'Música': this.music.enabled, 'Búsqueda de fotos': this.images.enabled, 'Generación de imágenes': this.images.canGenerate };
    return { db: this.leads.dbKind, features, services: this.alerts.status(), alerts: this.alerts.enabled, pending: (await this.leads.pending(this.followDays)).length, stats, funnel, reports: this.cfg.visitReports, portfolio: this.portfolio.visible().length, usage, approvals: (await this.approvals.pending()).length, workshop: { enabled: this.workshop.enabled, projects: projects.length, busy: this.workshop.busy() ?? null, jobs: projects.reduce((a, p) => a + (p.jobs || 0), 0) } };
  }

  /** Respaldo completo de la base, para descargar desde el panel. */
  @Get('backup')
  async backup(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.require(req);
    const { name, file } = await this.ops.dump();
    res.setHeader('Content-Type', 'application/gzip'); res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    return new StreamableFile(file);
  }

  @Get('conversations')
  async conversations(@Req() req: Request) { this.require(req); return { conversations: await this.leads.conversations(200) }; }

  @Get('conversations/:id')
  async conversation(@Req() req: Request, @Param('id') id: string) {
    this.require(req);
    const c = await this.leads.conversation(Number(id));
    if (!c) throw new HttpException({ error: 'no_existe' }, 404);
    return c;
  }

  @Delete('conversations/:id')
  async removeConversation(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.leads.removeConversation(Number(id)) }; }

  // ---- visitas: resumen de cada conversacion publica (sin transcripcion) ----
  @Get('visits')
  async listVisits(@Req() req: Request) { this.require(req); return { visits: await this.visits.list(300) }; }

  @Delete('visits/:id')
  async removeVisit(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.visits.remove(Number(id)) }; }

  // ---- portafolio: casos reales que el avatar puede contar ----
  private caseOut(c: Case) { return { ...c, visible: !!Number(c.visible), image: c.image ? `./imagenes/${c.image}` : '' }; }
  private async trying<T>(fn: () => Promise<T>): Promise<T> { try { return await fn(); } catch (e) { throw new HttpException({ error: 'invalido', message: (e as Error).message }, 400); } }

  @Get('portfolio')
  listCases(@Req() req: Request) { this.require(req); return { cases: this.portfolio.list().map((c) => this.caseOut(c)) }; }

  @Post('portfolio')
  async addCase(@Req() req: Request, @Body() body: Record<string, unknown>) { this.require(req); return this.caseOut(await this.trying(() => this.portfolio.save(body ?? {}))); }

  @Patch('portfolio/:id')
  async updateCase(@Req() req: Request, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    this.require(req);
    if (!this.portfolio.get(Number(id))) throw new HttpException({ error: 'no_existe' }, 404);
    return this.caseOut(await this.trying(() => this.portfolio.save(body ?? {}, Number(id))));
  }

  @Delete('portfolio/:id')
  async removeCase(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.portfolio.remove(Number(id)) }; }

  /** Foto de un caso: el cuerpo de la peticion es la imagen (el panel la reduce antes de enviarla). Tope 5 MB. */
  @Post('portfolio/:id/image')
  async caseImage(@Req() req: Request, @Param('id') id: string) {
    this.require(req);
    if (!this.portfolio.get(Number(id))) throw new HttpException({ error: 'no_existe' }, 404);
    const MAX = 5 * 1024 * 1024, chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) { size += chunk.length; if (size > MAX) throw new HttpException({ error: 'invalido', message: 'la foto pesa más de 5 MB' }, 413); chunks.push(chunk); }
    return this.caseOut(await this.trying(() => this.portfolio.setImage(Number(id), Buffer.concat(chunks))));
  }

  @Delete('portfolio/:id/image')
  async removeCaseImage(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.portfolio.clearImage(Number(id)) }; }

  /** Fallos del taller agrupados por tipo (huellas, H4). */
  @Get('taller/huellas')
  async failPrints(@Req() req: Request, @Query('dias') dias?: string) { this.require(req); return this.workshop.failPrints(Math.min(180, Math.max(1, Number(dias) || 30))); }

  /** Síntoma → pieza (H5): qué ajustar del arnés según lo que pasó. */
  @Get('taller/sintomas')
  async symptoms(@Req() req: Request, @Query('dias') dias?: string) { this.require(req); return this.workshop.symptoms(Math.min(180, Math.max(1, Number(dias) || 30))); }

  /** Cola del taller (H6): ver, aprobar, descartar y agregar. Nada corre sin un «sí» de Javier (este clic lo es). */
  @Get('taller/cola')
  queue(@Req() req: Request) { this.require(req); return { enabled: this.cfg.tallerQueue, busy: this.workshop.busy() ?? null, items: this.workshop.queueList(), projects: this.workshop.list().map((p) => p.name) }; }
  @Post('taller/cola')
  queueAct(@Req() req: Request, @Body() body: { accion?: unknown; id?: unknown; proyecto?: unknown; texto?: unknown }) {
    this.require(req);
    const id = Math.round(Number(body?.id));
    if (body?.accion === 'aprobar') { const r = this.workshop.queueApprove([id], 'panel'); if (!r.approved.length) throw new HttpException({ error: 'esa tarea ya no está pendiente' }, 409); return { ok: true }; }
    if (body?.accion === 'descartar') { if (!this.workshop.queueDiscard([id]).length) throw new HttpException({ error: 'esa tarea ya no está pendiente' }, 409); return { ok: true }; }
    if (body?.accion === 'agregar') { const r = this.workshop.queueAdd(String(body.proyecto ?? ''), body.texto, 'panel'); if (typeof r === 'string') throw new HttpException({ error: r }, 400); return { ok: true, item: r }; }
    throw new HttpException({ error: 'acción desconocida' }, 400);
  }

  /** Modo cripto: estado del gateway de PumpGrok (solo lectura). */
  @Get('cripto/estado')
  async criptoStatus(@Req() req: Request) { this.require(req); return this.cripto ? this.cripto.status() : { enabled: false }; }
  /** Modo cripto: bitácora de análisis (`?revisar=1` = solo los que esperan revisión). */
  @Get('cripto/analisis')
  async criptoHistory(@Req() req: Request, @Query('revisar') review?: string) { this.require(req); if (!this.cripto?.enabled) return { enabled: false, items: [] }; return { enabled: true, items: (await this.cripto.history(100, review === '1')).map((r: any) => ({ ...r, outcome: this.cripto!.outcomeOf(r) })) }; }
  /** Modo cripto: ranking del comité y posiciones en papel (con la bandeja). */
  @Get('cripto/ranking')
  async criptoRanking(@Req() req: Request) { this.require(req); if (!this.cripto?.enabled) throw new NotFoundException(); return this.cripto.ranking(); }
  @Get('cripto/papel')
  async criptoPaper(@Req() req: Request) { this.require(req); if (!this.cripto?.enabled) throw new NotFoundException(); return { items: await this.cripto.paperList() }; }
  @Post('cripto/papel')
  async criptoPaperNew(@Req() req: Request, @Body() body: { mint?: string; usd?: number }) { this.require(req); if (!this.cripto?.enabled) throw new NotFoundException(); const r = await this.cripto.paperCreate(String(body?.mint ?? ''), Number(body?.usd), 'panel'); if (!r.ok) throw new HttpException(r.error, 400); return r; }
  @Post('cripto/papel/:id')
  async criptoPaperDecide(@Req() req: Request, @Param('id') id: string, @Body() body: { decision?: string }) {
    this.require(req); if (!this.cripto?.enabled) throw new NotFoundException();
    const d = String(body?.decision ?? '');
    const r = d === 'cerrar' ? await this.cripto.paperClose(Number(id), 'panel') : d === 'aprobar' || d === 'descartar' ? await this.cripto.paperDecide(Number(id), d === 'aprobar') : { ok: false, error: 'decisión no válida' };
    if (!r.ok) throw new HttpException(r.error ?? 'no se pudo', 409); return r;
  }
  /** Modo cripto, X3b: billetera del bot (el firmante tiene la llave; aquí solo estado y acciones con sus topes). */
  @Get('cripto/billetera')
  async criptoWallet(@Req() req: Request) { this.require(req); if (!this.cripto?.enabled) throw new NotFoundException(); return this.cripto.wallet(); }
  @Post('cripto/billetera')
  async criptoWalletAction(@Req() req: Request, @Body() body: { accion?: string; sol?: number }) {
    this.require(req); if (!this.cripto?.enabled) throw new NotFoundException();
    try { return await this.cripto.walletAction(String(body?.accion ?? ''), { sol: body?.sol === undefined || body?.sol === null ? undefined : Number(body.sol) }); }
    catch (e) { throw new HttpException((e as Error).message, 409); }
  }
  /** Modo cripto, fusible: los límites que rigen, lo que cambia mañana y las últimas decisiones. Solo lectura: aflojar es editar limits.json a mano. */
  @Get('cripto/limites')
  async criptoLimits(@Req() req: Request) { this.require(req); if (!this.cripto?.enabled) throw new NotFoundException(); return this.cripto.limitsView(40); }
  /** Modo cripto, estrategias versionadas: cada prueba con sus números y su juicio. Solo lectura: una versión nueva se agrega en strategies/<nombre>.json. */
  @Get('cripto/estrategias')
  async criptoTrials(@Req() req: Request) { this.require(req); if (!this.cripto?.enabled) throw new NotFoundException(); return this.cripto.trialsView(); }
  /** Modo cripto, escucha (X1) y papel automático (X2): estado, y pausar o reanudar. */
  @Get('cripto/escucha')
  async criptoListen(@Req() req: Request) { this.require(req); if (!this.cripto?.enabled) throw new NotFoundException(); return this.cripto.listenStatus(); }
  @Post('cripto/escucha')
  async criptoListenSet(@Req() req: Request, @Body() body: { accion?: string }) {
    this.require(req); if (!this.cripto?.enabled) throw new NotFoundException();
    const a = String(body?.accion ?? ''); if (a !== 'pausar' && a !== 'reanudar') throw new HttpException('acción no válida', 400);
    await this.cripto.setPaused(a === 'pausar'); return { ok: true };
  }
  /** Modo cripto: marcar como revisado un análisis sin mayoría. */
  @Post('cripto/analisis/:id/revisado')
  async criptoReviewed(@Req() req: Request, @Param('id') id: string, @Body() body: { nota?: string }) {
    this.require(req);
    if (!this.cripto?.enabled) throw new NotFoundException();
    if (!(await this.cripto.markReviewed(Number(id), String(body?.nota ?? '')))) throw new NotFoundException('no hay un análisis pendiente de revisión con ese número');
    return { ok: true };
  }

  @Get('jobs')
  async jobs(@Req() req: Request) { this.require(req); return { jobs: await this.workshop.jobs(100), passes: await this.workshop.passes(150), promptDays: this.cfg.tallerPromptDays, hooks: this.workshop.hooks.mode }; }
  /** El prompt exacto que recibió Claude Code en una pasada (para repetir una falla). */
  @Get('jobs/pasada/:id')
  async passPrompt(@Req() req: Request, @Param('id') id: string) { this.require(req); const r = await this.workshop.passPrompt(Number(id)); if (!r) throw new NotFoundException(); return r; }

  // ---- casos de evaluación del taller: se marcan aquí y se corren aparte, con `npm run evaluar` ----
  @Get('evaluacion/casos')
  async evalCases(@Req() req: Request) { this.require(req); return { cases: await this.workshop.evalCases(), min: 20 }; }
  @Post('evaluacion/casos')
  async saveEvalCase(@Req() req: Request, @Body() body: { slug?: string; runAt?: string }) {
    this.require(req);
    const r = await this.workshop.saveCase(String(body?.slug ?? ''), String(body?.runAt ?? ''));
    if (!r.ok) throw new HttpException({ error: 'invalido', message: r.error }, 400);
    return r;
  }
  @Delete('evaluacion/casos/:id')
  async removeEvalCase(@Req() req: Request, @Param('id') id: string) { this.require(req); if (!(await this.workshop.removeCase(Number(id)))) throw new NotFoundException(); return { ok: true }; }
  /** Historial: resúmenes que Javier sube desde el archivo que deja el comando. Solo cifras; aquí no se corre nada. */
  @Get('evaluacion/corridas')
  async evalRuns(@Req() req: Request) { this.require(req); return { runs: await this.workshop.evalRuns() }; }
  @Post('evaluacion/corridas')
  async addEvalRun(@Req() req: Request, @Body() body: unknown) {
    this.require(req);
    const r = await this.workshop.addEvalRun(body);
    if (!r.ok) throw new HttpException({ error: 'invalido', message: r.error }, 400);
    return r;
  }
  @Delete('evaluacion/corridas/:id')
  async removeEvalRun(@Req() req: Request, @Param('id') id: string) { this.require(req); if (!(await this.workshop.removeEvalRun(Number(id)))) throw new NotFoundException(); return { ok: true }; }
  @Get('evaluacion/casos.json')
  async exportEvalCases(@Req() req: Request, @Res() res: Response) {
    this.require(req);
    res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="casos-minijavi.json"'); res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(await this.workshop.exportCases()));
  }

  // ---- interesados (solo desde un dispositivo registrado) ----
  /** Interesados con su calificacion (puntos, nivel y desglose). El puntaje ordena y sugiere: no cambia nada por si solo. */
  @Get('leads')
  async listLeads(@Req() req: Request) {
    this.require(req);
    const leads = await this.leads.list(), scores = this.scoring ? await this.scoring.forLeads(leads, (c) => this.optout.blocked(c)) : undefined;
    const marks = this.marks ? await this.marks.all() : undefined;
    return { statuses: STATUSES, scoring: this.scoring ? { ...this.scoring.table(), settings: this.scoring.editable(), accuracy: await this.marks?.accuracy() } : undefined,
      leads: leads.map((l) => ({ ...l, blocked: this.optout.blocked(l.contact), ...(scores?.get(l.id) ? { rating: scores.get(l.id) } : {}), ...(marks?.get(l.id) ? { ratingMark: marks.get(l.id) } : {}) })) };
  }

  /** Javier opina de la calificacion de un interesado: «bien», «mal» o '' para quitar la marca. No cambia el puntaje ni el estado. */
  @Post('leads/:id/calificacion')
  async markRating(@Req() req: Request, @Param('id') id: string, @Body() body: { mark?: string }) {
    this.require(req);
    if (!this.scoring || !this.marks) throw new HttpException({ error: 'sin_calificacion' }, 404);
    const lead = (await this.leads.list()).find((l) => l.id === Number(id));
    if (!lead) throw new HttpException({ error: 'no_existe' }, 404);
    const rating = (await this.scoring.forLeads([lead], (c) => this.optout.blocked(c))).get(lead.id);
    if (!(await this.marks.set(lead.id, String(body?.mark ?? ''), rating))) throw new HttpException({ error: 'no_se_puede', message: 'Ese interesado no tiene puntaje que marcar, o la marca no es válida.' }, 400);
    return { ok: true, accuracy: await this.marks.accuracy() };
  }

  // ---- no contactar: la lista se ve, se amplia a mano y solo aqui se quita una marca ----
  @Get('optouts')
  async optouts(@Req() req: Request) { this.require(req); return { optouts: await this.optout.list() }; }
  @Post('optouts')
  async addOptout(@Req() req: Request, @Body() body: { contact?: string; note?: string }) {
    this.require(req);
    const contact = String(body?.contact ?? '');
    if (!this.optout.key(contact)) throw new HttpException({ error: 'escribe un teléfono (con indicativo) o un correo' }, 400);
    return { ok: true, added: await this.optout.mark(contact, 'panel', String(body?.note ?? 'Marcado por Javier'), 'javier') };
  }
  @Delete('optouts/:id')
  async liftOptout(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.optout.lift(Number(id)) }; }

  @Get('leads.csv')
  async csv(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.require(req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="interesados.csv"');
    return '\ufeff' + (await this.leads.csv());
  }

  @Patch('leads/:id')
  async updateLead(@Req() req: Request, @Param('id') id: string, @Body() body: { status?: string; notes?: string }) {
    this.require(req); return { ok: await this.leads.update(Number(id), body ?? {}) };
  }

  @Delete('leads/:id')
  async removeLead(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.leads.remove(Number(id)) }; }

  // ---- autonomia: politica (limites que pone Javier) y bitacora de lo que el avatar hizo por su cuenta ----
  @Get('policy')
  async policyView(@Req() req: Request) {
    this.require(req);
    return { status: await this.actions.status(), settings: this.settings.list().filter((s) => s.group === 'politica' || s.group === 'horario'), kinds: ACTION_KINDS };
  }
  /** La bitacora solo se consulta: no hay forma de cambiarla ni de borrarla desde el panel. */
  @Get('actions')
  async actionsView(@Req() req: Request, @Query('status') status?: string, @Query('kind') kind?: string, @Query('q') q?: string, @Query('days') days?: string) {
    this.require(req);
    return { actions: await this.actions.list({ status: String(status ?? ''), kind: String(kind ?? ''), q: String(q ?? '').slice(0, 80), days: Math.min(365, Math.max(1, Number(days) || 30)) }), chain: await this.actions.verify(), kinds: ACTION_KINDS };
  }

  // ---- catalogo de precios: vacio = el avatar no dice precios ni envia ofertas ----
  @Get('catalog')
  catalogView(@Req() req: Request) { this.require(req); return { items: this.catalog.list(), empty: this.catalog.empty }; }
  @Post('catalog')
  async addPrice(@Req() req: Request, @Body() body: Record<string, unknown>) { this.require(req); try { return { ok: true, item: await this.catalog.save(body as any) }; } catch (e) { throw new HttpException({ error: (e as Error).message }, 400); } }
  @Patch('catalog/:id')
  async editPrice(@Req() req: Request, @Param('id') id: string, @Body() body: Record<string, unknown>) { this.require(req); try { return { ok: true, item: await this.catalog.save(body as any, Number(id)) }; } catch (e) { throw new HttpException({ error: (e as Error).message }, 400); } }
  @Delete('catalog/:id')
  async removePrice(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.catalog.remove(Number(id)) }; }

  // ---- bandeja de aprobaciones ----
  @Get('approvals')
  async approvalsView(@Req() req: Request) {
    this.require(req);
    const strip = (a: any) => ({ ...a, payload: undefined, nonce: undefined }); // lo que ejecuta la accion y la clave de los botones no salen del servidor
    return { pending: (await this.approvals.pending()).map(strip), waiting: (await this.approvals.waiting()).map(strip), recent: (await this.approvals.recent()).map(strip), kinds: ACTION_KINDS, telegram: { enabled: this.telegram.enabled, buttons: this.telegram.polling, problem: this.telegram.problem }, simulation: this.policy.simulation };
  }
  @Post('approvals/:id')
  async decideApproval(@Req() req: Request, @Param('id') id: string, @Body() body: { decision?: string }) {
    this.require(req);
    if (body?.decision !== 'aprobar' && body?.decision !== 'rechazar') throw new HttpException({ error: 'decision debe ser aprobar o rechazar' }, 400);
    return this.approvals.decide(Number(id), body.decision === 'aprobar', 'panel');
  }

  // ---- capa de decisiones: quien decide, registro, umbrales y prueba ----
  @Get('decisions')
  async decisionsView(@Req() req: Request, @Query('kind') kind?: string) {
    this.require(req);
    return { status: await this.decisions.status(), route: await this.decisions.routeStats(), capableModel: this.capable.label, capableProblem: this.capable.problem, settings: this.settings.list().filter((s) => s.group === 'ruta'), decisions: await this.decisions.list(100, typeof kind === 'string' && kind in KINDS ? kind : '') };
  }
  @Patch('settings')
  async setSetting(@Req() req: Request, @Body() body: { key?: string; value?: unknown }) {
    this.require(req);
    const err = await this.settings.set(String(body?.key ?? ''), body?.value);
    if (err) throw new HttpException({ error: err }, 400);
    return { ok: true };
  }
  @Patch('decisions/:id')
  async markDecision(@Req() req: Request, @Param('id') id: string, @Body() body: { mark?: string }) { this.require(req); return { ok: await this.decisions.mark(Number(id), String(body?.mark ?? '')) }; }
  /** Prueba un texto contra un tipo de decision, sin efectos: sirve para ver quien decide y con que confianza. */
  @Post('decisions/test')
  async testDecision(@Req() req: Request, @Body() body: { kind?: string; text?: string }) {
    this.require(req);
    const kind = String(body?.kind ?? ''), text = String(body?.text ?? '').trim().slice(0, 2000);
    if (!(kind in KINDS) || text.length < 2) throw new HttpException({ error: 'faltan kind o text' }, 400);
    const d = await this.decisions.decide(kind, text, QUESTIONS[kind as Kind], { subject: 'prueba del panel', budgetMs: 8000 });
    await d.id;
    return { shadow: d.shadow, ms: d.ms, answers: d.answers, logged: (await this.decisions.list(1, kind))[0] ?? null };
  }

  // ---- imagenes generadas con IA ----
  // ---- Demos "Crea tu propio asistente" (B2): ver, alargar y borrar ----
  @Get('demos')
  async listDemos(@Req() req: Request) {
    this.require(req);
    if (!this.demos) return { enabled: false, demos: [] };
    const rows = await this.demos.list(), totals = new Map<string, { sessions: number; minutes: number }>();
    for (const d of rows) totals.set(d.id, await this.demos.totals(d.id));
    return { enabled: this.demos.enabled, perDay: this.cfg.demoPageDailyMinutes, perChat: this.cfg.demoPageMinutes, totalToday: this.demos.totalMinutes(), totalCap: this.cfg.demoPageTotalMinutes, demos: rows.map((d) => {
      let p: any = {}; try { p = JSON.parse(d.profile || '{}'); } catch { /* fila con error */ }
      return { id: d.id, business: d.business, status: d.status, error: d.error, created: d.created_at, expires: d.expires_at, pages: d.pages, kind: d.kind, chunks: d.chunks, lead: d.lead_id || null,
        url: `/demo/${d.id}`, minutesToday: this.demos!.usedMinutes(d.id), sessions: totals.get(d.id)?.sessions ?? 0, minutes: totals.get(d.id)?.minutes ?? 0, ficha: String(p.ficha ?? '').slice(0, 1500), saludo: p.config?.saludo ?? '', preguntas: p.config?.preguntas ?? [], color: p.config?.color ?? '',
        image: p.config?.imagen ? `/imagenes/${p.config.imagen}` : '', imageError: p.config?.imagen ? '' : String(p.config?.imagenError ?? ''), portada: p.config?.portada ? `/p/${p.config.portada}/` : '' };
    }) };
  }
  @Post('demos/:id/alargar')
  async extendDemo(@Req() req: Request, @Param('id') id: string) {
    this.require(req);
    const until = await this.demos?.extend(String(id), this.cfg.demoDocDays);
    if (!until) throw new HttpException({ error: 'no_existe' }, 404);
    return { ok: true, expires: until };
  }
  @Delete('demos/:id')
  async removeDemo(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: !!(await this.demos?.remove(String(id))) }; }

  @Get('images')
  async generatedImages(@Req() req: Request) {
    this.require(req);
    return { enabled: this.images.canGenerate, images: (await this.images.listGenerated()).map((i) => ({ ...i, url: `/imagenes/${i.name}` })) };
  }
  @Delete('images/:id')
  async removeImage(@Req() req: Request, @Param('id') id: string) { this.require(req); return { ok: await this.images.removeGenerated(Number(id)) }; }

  // ---- taller de programacion (solo desde un dispositivo registrado) ----
  @Get('projects')
  async projects(@Req() req: Request) {
    this.require(req);
    const origin = `${isHttps(req) ? 'https' : 'http'}://${req.headers.host}`;
    const projects = await Promise.all(this.workshop.list().map(async (p) => {
      const url = this.workshop.siteUrl(p.slug, origin);
      return {
        slug: p.slug, name: p.name, status: p.status, updatedAt: p.updatedAt, jobs: p.jobs, lastTask: p.lastTask ?? '', lastSummary: p.lastSummary ?? '', pattern: p.pattern ?? '', check: p.check ?? null, repaired: !!p.repaired, run: p.run ?? null, variants: p.variants?.items.map((i) => i.n) ?? [], deadEnds: this.workshop.deadEnds(p.slug), contract: this.workshop.contract(p.slug).clauses, audit: p.audit ?? null, github: p.github ?? null, versions: await this.workshop.versions(p.slug),
        url, qr: url ? await QRCode.toDataURL(url, { margin: 1, width: 240 }) : '', files: this.workshop.files(p.slug, 60),
      };
    }));
    return { enabled: this.workshop.enabled, busy: this.workshop.busy() ?? null, progress: this.workshop.progress(), projects, metrics: this.workshop.enabled ? await this.workshop.metrics(30) : null, canPublish: this.workshop.canPublish, backup: this.workshop.backupStatus,
      patterns: PATTERN_KEYS.map((k) => ({ key: k, label: PATTERNS[k].label, ready: PATTERNS[k].ready, stage: PATTERNS[k].stage })) };
  }

  /** Patron fijo de un proyecto: sus encargos siguientes van con ese (vacio = lo decide el selector). */
  /** Javier elige una variante de un encargo en paralelo: pasa a ser el proyecto y las demás se borran. */
  @Post('projects/:slug/variante')
  async projectVariant(@Req() req: Request, @Param('slug') slug: string, @Body() body: { n?: unknown }) {
    this.require(req);
    const text = await this.workshop.pick(slug, Number(body?.n));
    if (text.startsWith('NO ')) throw new HttpException({ error: text }, 409);
    return { ok: true, text };
  }

  @Post('projects/:slug/patron')
  projectPattern(@Req() req: Request, @Param('slug') slug: string, @Body() body: { patron?: unknown }) {
    this.require(req);
    const r = this.workshop.setPattern(slug, body?.patron ?? '');
    if (!r) throw new HttpException({ error: 'proyecto o patrón desconocido' }, 400);
    return { ok: true, ...r };
  }

  /** Contrato del proyecto (H3): Javier agrega o quita reglas desde el panel. */
  @Post('projects/:slug/contrato')
  projectContract(@Req() req: Request, @Param('slug') slug: string, @Body() body: { accion?: unknown; tipo?: unknown; texto?: unknown; clase?: unknown; ruta?: unknown; buscar?: unknown; numero?: unknown }) {
    this.require(req);
    if (body?.accion === 'quitar') {
      if (!this.workshop.removeClause(slug, Math.round(Number(body.numero)))) throw new HttpException({ error: 'no existe esa cláusula' }, 404);
      return { ok: true };
    }
    const r = this.workshop.addClause(slug, { kind: body?.tipo, text: body?.texto, check: body?.clase ? { clase: body.clase, ruta: body.ruta, texto: body.buscar } : undefined }, 'panel');
    if (typeof r === 'string') throw new HttpException({ error: r }, 400);
    return { ok: true, ...r };
  }

  /** Javier olvida los callejones sin salida de un proyecto (el taller deja de recibirlos). */
  @Delete('projects/:slug/callejones')
  clearDeadEnds(@Req() req: Request, @Param('slug') slug: string) {
    this.require(req);
    if (!this.workshop.clearDeadEnds(slug)) throw new HttpException({ error: 'no_existe' }, 404);
    return { ok: true };
  }

  /** Borra el proyecto con su codigo y su sitio publicado. No se puede deshacer. */
  @Delete('projects/:slug')
  async removeProject(@Req() req: Request, @Param('slug') slug: string) {
    this.require(req);
    const err = await this.workshop.remove(slug);
    if (err) throw new HttpException({ error: err }, err === 'no_existe' ? 404 : err === 'ocupado' ? 409 : 500);
    return { ok: true };
  }

  /** Publica el historial del proyecto en un repositorio privado de GitHub que ya existe. Es el clic del dueño: no hay otra via. */
  @Post('projects/:slug/publicar')
  async publishProject(@Req() req: Request, @Param('slug') slug: string, @Body() body: { repo?: unknown }) {
    this.require(req);
    const r = await this.workshop.publish(slug, String(body?.repo ?? ''));
    if (!r.ok) throw new HttpException({ error: r.error, files: r.files ?? [] }, 400);
    return { ok: true, published: r.published };
  }

  /** Descarga el proyecto como .tar.gz (sin node_modules ni .git). tar no sigue enlaces simbolicos. */
  @Get('projects/:slug/descargar')
  download(@Req() req: Request, @Param('slug') slug: string, @Res() res: Response) {
    this.require(req);
    if (!this.workshop.list().some((p) => p.slug === slug)) throw new HttpException({ error: 'no_existe' }, 404);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.tar.gz"`);
    const tar = spawn('tar', ['-czf', '-', '--exclude=node_modules', '--exclude=.git', '-C', dirname(this.workshop.dir(slug)), slug], { stdio: ['ignore', 'pipe', 'ignore'] });
    tar.stdout.pipe(res);
    tar.on('error', () => res.destroy());
    res.on('close', () => tar.kill());
  }
}
