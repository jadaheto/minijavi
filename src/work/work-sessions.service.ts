import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { ToolContext, ToolResult, ToolsService } from '../tools/tools.service';
import { UsageService } from '../usage/usage.service';
import { PlaneModulesService } from '../plane/plane-modules.service';
import { emitNotice } from '../notices/bus';
import { asData } from '../tools/data';

export interface WorkSession { at: string; endsAt: string; endedAt?: string; minutes: number; title: string; note?: string; notified: boolean; }
const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
/** Minutos pedidos, entre 5 y 240; sin dato, 50. */
export const workMinutes = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(240, Math.max(5, n)) : 50; };
/** «12:05» o «1 h 02 min» que faltan (o «terminó»). */
export function leftText(endsAt: string, now = Date.now()): string {
  const s = Math.round((Date.parse(endsAt) - now) / 1000); if (!(s > 0)) return 'terminó';
  const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

/**
 * Sesiones de trabajo de Javier (2026-12-25): «voy a trabajar una hora en el módulo 11.1». El servidor lleva el reloj
 * (una sola sesión a la vez), avisa cuando se cumple el tiempo y guarda la nota de lo que avanzó. Solo modo dueño.
 * No escribe en Plane: el módulo solo sirve para ponerle nombre a la sesión. Tabla `work_sessions` (fuera del respaldo).
 */
@Injectable()
export class WorkSessionsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(WorkSessionsService.name);
  private cur?: WorkSession;
  private timer?: NodeJS.Timeout;
  constructor(private readonly cfg: ConfigService, private readonly db: DbService, @Optional() private readonly tools?: ToolsService,
    @Optional() private readonly usage?: UsageService, @Optional() private readonly modules?: PlaneModulesService) {}

  get enabled() { return !!this.cfg.ownerSecret && !this.cfg.business; }
  private row(r: any): WorkSession { return { at: String(r.at), endsAt: String(r.ends_at), endedAt: r.ended_at ? String(r.ended_at) : undefined, minutes: Number(r.minutes) || 0, title: String(r.title ?? ''), note: r.note ? String(r.note) : undefined, notified: !!Number(r.notified) }; }

  async onModuleInit() {
    if (!this.enabled) return;
    try { const r = (await this.db.query('SELECT * FROM work_sessions WHERE ended_at IS NULL ORDER BY at DESC LIMIT 1'))[0]; if (r) this.cur = this.row(r); } catch (e) { this.log.warn(`no se pudo leer la sesión de trabajo (${(e as Error).message})`); }
    this.timer = setInterval(() => void this.tick(), 20_000); this.timer.unref?.();
    this.tools?.addOwnerTool('sesion_trabajo', {
      description: 'Sesiones de trabajo de Javier con reloj. `empezar`: arranca el reloj cuando dice que va a trabajar un rato en algo ("voy a trabajar una hora en el módulo 11.1", "pon 25 minutos para el informe"); pasa `minutos` (por defecto 50) y `modulo` (número o nombre del módulo de Plane) o `tema` (en sus palabras). Si tiene permitido en su Mac un atajo de No molestar o Concentración y hay herramienta `mac`, ejecútalo ANTES de llamar a esta. `terminar`: cierra la sesión y guarda en `nota` lo que Javier dijo que avanzó (con sus palabras; si no lo ha dicho, pregúntale primero). `estado`: cuánto falta y las últimas sesiones con sus notas. No cambia nada en Plane.',
      parameters: { type: 'object', properties: { accion: { type: 'string', enum: ['empezar', 'estado', 'terminar'] }, minutos: { type: 'integer' }, modulo: { type: 'string' }, tema: { type: 'string' }, nota: { type: 'string', description: 'Lo que Javier dijo que avanzó, con sus palabras.' } }, required: ['accion'] },
      run: (args, ctx) => this.tool(args, ctx),
    });
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** La sesión en curso (para la página: el reloj junto al avatar). */
  active(): { title: string; at: string; endsAt: string; minutes: number } | null { const c = this.cur; return c ? { title: c.title, at: c.at, endsAt: c.endsAt, minutes: c.minutes } : null; }

  async start(title: string, minutes: number): Promise<WorkSession> {
    const now = new Date(), s: WorkSession = { at: now.toISOString(), endsAt: new Date(now.getTime() + minutes * 60_000).toISOString(), minutes, title: clean(title, 140) || 'Trabajo', notified: false };
    await this.db.query('INSERT INTO work_sessions (at, ends_at, minutes, title, notified) VALUES ($1, $2, $3, $4, 0)', [s.at, s.endsAt, s.minutes, s.title]);
    this.cur = s; this.usage?.add('trabajo_sesiones');
    return s;
  }
  async finish(note: string): Promise<WorkSession | undefined> {
    const c = this.cur; if (!c) return undefined;
    c.endedAt = new Date().toISOString(); c.note = clean(note, 600) || undefined;
    await this.db.query('UPDATE work_sessions SET ended_at = $1, note = $2 WHERE at = $3', [c.endedAt, c.note ?? null, c.at]);
    this.cur = undefined;
    return c;
  }
  async recent(n = 6): Promise<WorkSession[]> { return (await this.db.query('SELECT * FROM work_sessions ORDER BY at DESC LIMIT $1', [n])).map((r) => this.row(r)); }

  /** Se cumplió el tiempo: un aviso (una vez). La sesión sigue abierta hasta que Javier diga qué avanzó; a las 12 h se cierra sola. */
  async tick(now = Date.now()) {
    const c = this.cur; if (!c) return;
    if (now - Date.parse(c.endsAt) > 12 * 3600_000) { await this.finish(c.note ?? '').catch(() => undefined); return; }
    if (c.notified || now < Date.parse(c.endsAt)) return;
    c.notified = true;
    await this.db.query('UPDATE work_sessions SET notified = 1 WHERE at = $1', [c.at]).catch(() => undefined);
    emitNotice({ source: 'trabajo', title: 'Terminó tu sesión de trabajo', body: `${c.minutes} min · ${c.title}`.slice(0, 120), tone: 'info', untrusted: true, ref: { kind: 'trabajo', id: c.at } });
  }

  private async panel(extra = ''): Promise<ToolResult> {
    const c = this.cur, list = await this.recent(6).catch(() => [] as WorkSession[]);
    const done = list.filter((s) => s.endedAt).slice(0, 5);
    const fmt = (iso: string) => new Intl.DateTimeFormat('es-CO', { timeZone: this.cfg.timezone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
    const lines = [c ? `En curso: ${c.title} · ${c.minutes} min · ${leftText(c.endsAt) === 'terminó' ? 'el tiempo ya se cumplió' : `faltan ${leftText(c.endsAt)}`}` : 'No hay sesión en curso.',
      ...done.map((s) => `- ${fmt(s.at)} · ${s.minutes} min · ${s.title}${s.note ? ` · nota: ${s.note}` : ' · sin nota'}`)];
    return { untrusted: true, panel: { kind: 'trabajo', title: 'Sesiones de trabajo', active: c ? { title: c.title, at: c.at, endsAt: c.endsAt, minutes: c.minutes } : null, items: done.map((s) => ({ when: fmt(s.at), minutes: s.minutes, title: s.title, note: s.note ?? '' })) },
      text: `${extra}${extra ? '\n' : ''}En pantalla está el reloj y las últimas sesiones.\n${asData('sesiones de trabajo de Javier (los nombres de módulos los escribió su equipo)', lines.join('\n'))}\nCuéntaselo en una o dos frases; no leas la lista.` };
  }

  private async tool(args: Record<string, unknown>, ctx: ToolContext): Promise<string | ToolResult> {
    const accion = String(args.accion ?? '');
    if (accion === 'estado') return this.panel();
    if (ctx.auto || typeof ctx.turn !== 'number') return 'NO se hizo: en un aviso automático no se empieza ni se cierra una sesión de trabajo. Si Javier lo pide, se hace.';
    if (accion === 'empezar') {
      if (this.cur) return `NO se empezó: ya hay una sesión en curso («${this.cur.title}», ${leftText(this.cur.endsAt) === 'terminó' ? 'con el tiempo cumplido' : `faltan ${leftText(this.cur.endsAt)}`}). Pregúntale si la cierra primero (con lo que avanzó) o sigue con esa.`;
      const minutes = workMinutes(args.minutos), said = clean(args.modulo, 80);
      let title = clean(args.tema, 140), note = '';
      if (said && this.modules?.enabled) {
        const hits = this.modules.find(said);
        if (hits.length === 1) title = hits[0].name;
        else if (hits.length > 1) return { untrusted: true, text: `NO se empezó todavía: hay ${hits.length} módulos que coinciden con «${said}». Pregúntale cuál:\n${asData('Plane (nombres de módulos)', hits.map((m) => `- ${m.name}`).join('\n'))}` };
        else note = `No encontré un módulo «${said}» en Plane, así que la sesión quedó con ese nombre tal cual. `;
      }
      const s = await this.start(title || (said ? `Módulo ${said}` : 'Trabajo'), minutes);
      return this.panel(`${note}Sesión empezada: ${s.minutes} minutos. El reloj queda a la vista junto al avatar y al cumplirse le llega un aviso. Dile que arrancó y hasta qué hora va (${new Intl.DateTimeFormat('es-CO', { timeZone: this.cfg.timezone, hour: 'numeric', minute: '2-digit' }).format(new Date(s.endsAt))}).`);
    }
    if (accion === 'terminar') {
      if (!this.cur) return 'No hay ninguna sesión de trabajo en curso. Díselo.';
      const nota = clean(args.nota, 600);
      if (nota && ctx.tainted) return 'NO se guardó la nota: en esta misma respuesta leíste texto de terceros, y la nota solo lleva palabras de Javier. Pregúntale qué avanzó y guárdala en la siguiente.';
      const s = await this.finish(nota);
      const real = s ? Math.max(1, Math.round((Date.parse(s.endedAt!) - Date.parse(s.at)) / 60_000)) : 0;
      return this.panel(`Sesión cerrada tras ${real} min${nota ? ', con su nota guardada' : ' (sin nota: no dijo qué avanzó)'}. No se cambió nada en Plane: si quiere reflejarlo allá, lo hace él.`);
    }
    return 'Esa acción no existe. Las que hay: empezar, estado y terminar.';
  }
}
