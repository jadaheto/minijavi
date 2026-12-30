import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { ToolContext, ToolResult, ToolsService } from '../tools/tools.service';
import { UsageService } from '../usage/usage.service';
import { BriefService } from '../brief/brief.service';
import { DayData, FOCUS, Focus, Goals, HealthNote, METRIC_KEYS, MetricKey, NoteKind, buildPanel, describe, parsePayload } from './health';

/**
 * Salud de Javier. Recibe lo que envia el atajo de su iPhone (`POST /api/salud` con su propia clave), lo guarda por dia y
 * se lo cuenta SOLO a el: la herramienta `salud` es del dueño y nada de esto llega a una sesion publica.
 *
 * Guarda una fila por dia y medida (lo ultimo que llego gana) y las notas del dia (entrenamientos, medicamentos, ciclo).
 * Se borra lo que tenga mas de `SALUD_DIAS`. Las dos tablas quedan FUERA del respaldo diario que va a Telegram.
 */
@Injectable()
export class HealthService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(HealthService.name);
  private timer?: NodeJS.Timeout;
  private readonly fails = new Map<string, { n: number; until: number }>();
  private lastAt = '';

  constructor(private readonly cfg: ConfigService, private readonly db: DbService, @Optional() private readonly usage?: UsageService, @Optional() private readonly tools?: ToolsService, @Optional() private readonly briefSvc?: BriefService) {}

  /** Por que no esta disponible ('' = si). */
  get problem(): string {
    if (!this.cfg.health) return 'la salud está apagada (SALUD=0)';
    if (!this.cfg.ownerSecret) return 'solo existe en modo dueño';
    if (this.cfg.healthKey.length < 24) return 'falta SALUD_CLAVE (una clave de 24 caracteres o más) en el servidor';
    return '';
  }
  get enabled() { return !this.problem; }
  get goals(): Goals { return this.cfg.healthGoals; }
  today() { return new Intl.DateTimeFormat('en-CA', { timeZone: this.cfg.timezone }).format(new Date()); }

  onModuleInit() {
    if (!this.enabled) return;
    if (this.briefSvc) this.briefSvc.healthBrief = () => this.brief();
    void this.purge(); this.timer = setInterval(() => void this.purge(), 12 * 3_600_000); this.timer.unref?.();
    this.tools?.addOwnerTool('salud', {
      description: 'Datos de salud de Javier, tomados de su iPhone y su Apple Watch (pasos, energía, ejercicio, sueño, ritmo en reposo, variabilidad, oxígeno, peso, presión, entrenamientos, medicamentos y ciclo). `que` elige el enfoque: hoy, semana, mes, sueno, actividad, corazon, peso, presion, medicamentos o ciclo. Muestra el panel en pantalla. Los datos llegan cuando corre el atajo del teléfono (no son en vivo): di de cuándo son si no son de hoy. Informa y compara con su propio promedio; NO diagnostiques, no interpretes síntomas ni des consejo médico: si algo le preocupa, que lo consulte con su médico.',
      parameters: { type: 'object', properties: { que: { type: 'string', enum: FOCUS } }, required: [] },
      run: (args, ctx) => this.tool(args, ctx),
    });
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** ¿La clave del atajo es la buena? Comparacion en tiempo constante; 5 fallos por direccion → 15 min sin atender. */
  checkKey(key: string, ip: string): 'ok' | 'mala' | 'bloqueada' {
    const f = this.fails.get(ip); if (f && f.until > Date.now()) return 'bloqueada';
    const h = (s: string) => createHash('sha256').update(s).digest(), good = this.enabled && !!key && timingSafeEqual(h(key), h(this.cfg.healthKey));
    if (good) { this.fails.delete(ip); return 'ok'; }
    const n = (f?.n ?? 0) + 1; this.fails.set(ip, { n, until: n >= 5 ? Date.now() + 15 * 60_000 : 0 }); if (this.fails.size > 500) this.fails.delete(this.fails.keys().next().value as string);
    return 'mala';
  }

  /** Guarda lo que mando el atajo. Devuelve que se guardo y que no se reconocio (sin repetir valores). */
  async ingest(body: unknown): Promise<{ ok: boolean; text: string; day?: string; saved?: string[]; rejected?: string[]; why?: string[] }> {
    const p = parsePayload(body, this.today());
    if (!p) return { ok: false, text: 'No llegó ninguna medida reconocida, o el día no es de esta semana.' };
    const at = new Date().toISOString();
    for (const k of Object.keys(p.metrics) as MetricKey[]) {
      await this.db.query('DELETE FROM health_days WHERE day = $1 AND key = $2', [p.day, k]);
      await this.db.query('INSERT INTO health_days (day, key, value, at) VALUES ($1, $2, $3, $4)', [p.day, k, p.metrics[k], at]);
    }
    // Las notas de una clase que llego reemplazan a las de ese dia (el atajo manda la lista completa cada vez).
    for (const kind of p.kinds) await this.db.query('DELETE FROM health_notes WHERE day = $1 AND kind = $2', [p.day, kind]);
    for (const n of p.notes) await this.db.query('INSERT INTO health_notes (day, kind, text, at) VALUES ($1, $2, $3, $4)', [p.day, n.kind, n.text, at]);
    this.lastAt = at; this.usage?.add('salud_envios');
    return { ok: true, text: 'Guardado.', day: p.day, saved: [...Object.keys(p.metrics), ...p.kinds], rejected: p.rejected, why: p.why };
  }

  /** Los ultimos `n` dias con datos (hasta 90). */
  async days(n = 30): Promise<DayData[]> {
    const from = new Date(Date.parse(`${this.today()}T12:00:00Z`) - Math.max(1, Math.min(90, n)) * 86_400_000).toISOString().slice(0, 10); // contado desde «hoy» del negocio, no desde el reloj del servidor
    const rows = await this.db.query<{ day: string; key: string; value: number }>('SELECT day, key, value FROM health_days WHERE day >= $1 ORDER BY day', [from]);
    const notes = await this.db.query<{ day: string; kind: string; text: string }>('SELECT day, kind, text FROM health_notes WHERE day >= $1 ORDER BY id', [from]);
    const map = new Map<string, DayData>(), get = (day: string) => { let d = map.get(day); if (!d) { d = { day, metrics: {}, notes: [] }; map.set(day, d); } return d; };
    for (const r of rows) if ((METRIC_KEYS as string[]).includes(r.key)) get(r.day).metrics[r.key as MetricKey] = Number(r.value);
    for (const r of notes) get(r.day).notes.push({ kind: r.kind as NoteKind, text: r.text } as HealthNote);
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
  }
  async status() { const [r] = await this.db.query<{ at: string }>('SELECT at FROM health_days ORDER BY at DESC LIMIT 1', []); const [c] = await this.db.query<{ n: number }>('SELECT COUNT(DISTINCT day) AS n FROM health_days', []); return { enabled: this.enabled, problem: this.problem, lastAt: r?.at ?? this.lastAt, days: Number(c?.n) || 0, keep: this.cfg.healthDays, goals: this.goals }; }
  async purge() { try { const cut = new Date(Date.now() - this.cfg.healthDays * 86_400_000).toISOString().slice(0, 10); await this.db.query('DELETE FROM health_days WHERE day < $1', [cut]); await this.db.query('DELETE FROM health_notes WHERE day < $1', [cut]); } catch (e) { this.log.warn(`no se pudo limpiar la salud: ${(e as Error).message}`); } }
  async erase() { await this.db.query('DELETE FROM health_days WHERE day <> $1', ['']); await this.db.query('DELETE FROM health_notes WHERE day <> $1', ['']); }

  /** Lo que ve el resumen de la mañana: una linea corta con anoche y ayer, o nada. */
  async brief(): Promise<{ line: string; sleep?: number; steps?: number } | undefined> {
    if (!this.enabled) return undefined;
    const days = await this.days(8), today = this.today(), last = days.at(-1);
    if (!last || (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${last.day}T12:00:00Z`)) / 86_400_000 > 1) return undefined;
    const prev = days.filter((d) => d.day < today).at(-1), sleep = last.metrics.sueno_h, steps = (prev ?? last).metrics.pasos, bits: string[] = [];
    if (typeof sleep === 'number') bits.push(`dormiste ${Math.floor(sleep)} h ${Math.round((sleep % 1) * 60)} min`);
    if (typeof steps === 'number') bits.push(`${prev ? 'ayer' : 'hoy'} ${Math.round(steps).toLocaleString('es-CO')} pasos`);
    if (typeof last.metrics.ritmo_reposo === 'number') bits.push(`ritmo en reposo ${last.metrics.ritmo_reposo}`);
    return bits.length ? { line: bits.join(' · '), sleep, steps } : undefined;
  }

  private async tool(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | string> {
    if (!ctx.owner) return 'Error: esa herramienta no existe.';
    const focus = (FOCUS as string[]).includes(String(args.que)) ? (String(args.que) as Focus) : 'hoy';
    const days = await this.days(focus === 'mes' ? 31 : 14), today = this.today();
    this.usage?.add('salud_consultas');
    const panel = buildPanel(days, today, focus, this.goals);
    return { text: `${describe(days, today, focus, this.goals)}\n${panel ? 'En pantalla ya salió el panel de salud: no leas todas las cifras, di lo principal en dos o tres frases. ' : ''}Son datos del iPhone y el Apple Watch de Javier, no son en vivo. Solo informa y compara con su propio promedio: no diagnostiques ni des consejo médico.`, ...(panel ? { panel } : {}) };
  }
}
