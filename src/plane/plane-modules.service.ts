import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { PlaneMcpService } from '../mcp/plane-mcp.service';
import { AlertsService } from '../ops/alerts.service';
import { UsageService } from '../usage/usage.service';
import { ToolsService } from '../tools/tools.service';
import { BriefService } from '../brief/brief.service';
import { emitNotice } from '../notices/bus';
import { asData } from '../tools/data';
import { ModuleEntry, MyTask, STATUS_LABEL, buildView, findModule, myTasks, readModule } from './modules';

const META_KEY = 'plane_modulos';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Módulos de Plane de Javier (2026-12-25). Revisa cada cierto tiempo los módulos de UN proyecto (`PLANE_MODULOS_PROYECTO`),
 * guarda cuáles tienen tareas asignadas a él y avisa de lo nuevo. Solo lectura: usa `get_me`, `get_project`, `list_states`,
 * `list_modules` y `list_module_work_items`, que ya están en la lista de consulta del MCP de Plane.
 * Para no hacer cien consultas en cada vuelta, las tareas de un módulo solo se vuelven a pedir si cambió su estado, sus
 * cifras o su fecha; una vez al día se repasan todos (una tarea puede cambiar de dueño sin mover las cifras).
 */
@Injectable()
export class PlaneModulesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PlaneModulesService.name);
  private entries: ModuleEntry[] = [];
  private project = { id: '', name: '', identifier: '' };
  private me = '';
  private groups = new Map<string, string>();
  private groupsAt = 0;
  private lastFull = 0;
  private baseline = false;                      // ya hubo un repaso completo: desde ahí lo nuevo se avisa
  private notified: string[] = [];               // avisos de vencimiento ya dados (módulo|fecha)
  private timer?: NodeJS.Timeout;
  private scanning?: Promise<{ modules: number; mine: number; error?: string }>;
  lastScan = 0; lastError = '';

  constructor(private readonly cfg: ConfigService, private readonly db: DbService, private readonly plane: PlaneMcpService,
    @Optional() private readonly alerts?: AlertsService, @Optional() private readonly usage?: UsageService,
    @Optional() private readonly tools?: ToolsService, @Optional() private readonly briefSvc?: BriefService) {}

  get projectId() { return (this.cfg.planeModulesProject.match(UUID)?.[0] ?? '').toLowerCase(); }
  get enabled() { return !!this.projectId && this.plane.enabled && !this.cfg.business; }
  private today() { return new Intl.DateTimeFormat('en-CA', { timeZone: this.cfg.timezone }).format(new Date()); }

  async onModuleInit() {
    if (!this.enabled) return;
    try {
      const raw = (await this.db.query('SELECT value FROM meta WHERE key = $1', [META_KEY]))[0]?.value;
      const s = raw ? JSON.parse(String(raw)) : undefined;
      if (s && s.project?.id === this.projectId && Array.isArray(s.entries)) { this.entries = s.entries; this.project = s.project; this.me = String(s.me ?? ''); this.lastFull = Number(s.lastFull) || 0; this.baseline = !!s.baseline; this.notified = Array.isArray(s.notified) ? s.notified.slice(-200) : []; this.lastScan = Number(s.lastScan) || 0; }
    } catch (e) { this.log.warn(`no se pudo leer lo guardado de los módulos (${(e as Error).message})`); }
    if (this.briefSvc) this.briefSvc.modulesBrief = () => this.brief();
    this.register();
    if (this.cfg.planeModulesMin > 0) {
      this.timer = setInterval(() => void this.scan(), this.cfg.planeModulesMin * 60_000); this.timer.unref();
      setTimeout(() => void this.scan(), 25_000).unref();
    }
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private async save() {
    const value = JSON.stringify({ project: this.project, me: this.me, entries: this.entries, lastFull: this.lastFull, baseline: this.baseline, notified: this.notified.slice(-200), lastScan: this.lastScan });
    await this.db.query('INSERT INTO meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [META_KEY, value]).catch((e) => this.log.warn(`no se pudieron guardar los módulos (${(e as Error).message})`));
  }

  /** Todas las páginas de una lista de Plane (con tope). */
  private async pages(tool: string, args: Record<string, unknown>, max: number): Promise<any[]> {
    const out: any[] = []; let cursor: string | undefined;
    for (let i = 0; i < max; i++) {
      const r = await this.plane.read(tool, { ...args, per_page: 100, ...(cursor ? { cursor } : {}) });
      out.push(...(Array.isArray(r?.results) ? r.results : []));
      cursor = typeof r?.next_cursor === 'string' && r.next_cursor && out.length < (Number(r?.total_count) || 0) ? r.next_cursor : undefined;
      if (!cursor) break;
    }
    return out;
  }

  /** Revisa Plane. Una sola a la vez; `full` vuelve a pedir las tareas de todos los módulos. */
  scan(full = false) { return (this.scanning ??= this.doScan(full).finally(() => { this.scanning = undefined; })); }

  private async doScan(full: boolean): Promise<{ modules: number; mine: number; error?: string }> {
    if (!this.enabled) return { modules: 0, mine: 0, error: 'los módulos de Plane no están configurados' };
    try {
      if (!this.me) this.me = String((await this.plane.read('get_me', {}))?.id ?? '');
      if (!this.me) throw new Error('Plane no dijo cuál es el usuario de Javier');
      if (!this.project.id) { const p = await this.plane.read('get_project', { project_id: this.projectId }); this.project = { id: this.projectId, name: String(p?.name ?? '').replace(/[<>\u0000-\u001f]/g, ' ').trim().slice(0, 80), identifier: String(p?.identifier ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) }; }
      if (Date.now() - this.groupsAt > 6 * 3600_000) {
        const st = await this.plane.read('list_states', { project_id: this.projectId });
        this.groups = new Map((st?.results ?? []).map((s: any) => [String(s.id), String(s.group ?? '')])); this.groupsAt = Date.now();
      }
      const mods = (await this.pages('list_modules', { project_id: this.projectId }, 5)).map(readModule).filter((m): m is NonNullable<typeof m> => !!m);
      if (!mods.length) throw new Error('Plane no devolvió módulos');
      const prev = new Map(this.entries.map((e) => [e.id, e]));
      const doFull = full || !this.baseline || Date.now() - this.lastFull > 24 * 3600_000;
      const next: ModuleEntry[] = [], fresh: { task: MyTask; module: string }[] = [];
      let asked = 0, failed = 0;
      for (const m of mods) {
        const old = prev.get(m.id);
        if (!doFull && old && old.sig === m.sig) { next.push({ ...old, ...m }); continue; }
        if (asked >= 200) { next.push({ ...m, scanned: old?.scanned ?? 0, mine: old?.mine ?? [] }); continue; }
        try {
          asked++; if (asked > 1) await sleep(120); // sin prisa: es trabajo de fondo
          const mine = m.total ? myTasks(await this.pages('list_module_work_items', { project_id: this.projectId, module_id: m.id }, 4), this.me, this.groups, this.project.identifier) : [];
          if (this.baseline) { const had = new Set((old?.mine ?? []).map((t) => t.key)); for (const t of mine) if (t.open && !had.has(t.key)) fresh.push({ task: t, module: m.name }); }
          next.push({ ...m, scanned: Date.now(), mine });
        } catch { failed++; next.push({ ...m, scanned: old?.scanned ?? 0, mine: old?.mine ?? [], sig: old ? old.sig : '' }); } // se reintenta en la vuelta siguiente
      }
      if (failed >= 3 && failed === asked) throw new Error('Plane no dejó leer las tareas de ningún módulo'); // uno o dos que fallan no son «todo Plane»
      this.entries = next; this.lastScan = Date.now(); this.lastError = failed ? `${failed} módulos no se pudieron leer` : '';
      if (doFull && !failed) { this.lastFull = Date.now(); this.baseline = true; }
      this.usage?.add('plane_modulos_consultas', asked);
      this.announce(fresh);
      await this.save();
      const mine = next.filter((e) => e.mine.length).length;
      if (asked) this.log.log(`módulos de Plane: ${next.length} (${mine} con tareas de Javier), ${asked} revisados${failed ? `, ${failed} con fallo` : ''}`);
      return { modules: next.length, mine };
    } catch (e) {
      this.lastError = (e as Error).message.slice(0, 200); this.log.warn(`no se pudieron revisar los módulos de Plane (${this.lastError})`);
      return { modules: this.entries.length, mine: this.entries.filter((x) => x.mine.length).length, error: this.lastError };
    }
  }

  /** Avisos: tareas nuevas asignadas a Javier en un módulo, y módulos suyos que vencen en 3 días o ya se pasaron (una vez por fecha). */
  private announce(fresh: { task: MyTask; module: string }[]) {
    if (fresh.length) {
      if (fresh.length > 3) emitNotice({ source: 'plane', title: `${fresh.length} tareas nuevas en tus módulos`, body: fresh.slice(0, 3).map((f) => f.task.key).join(', '), tone: 'info', untrusted: true, ref: { kind: 'modulo', id: fresh[0].task.key } });
      else for (const f of fresh) emitNotice({ source: 'plane', title: 'Tarea nueva en un módulo', body: `${f.task.key} · ${f.task.name}`, tone: 'info', untrusted: true, ref: { kind: 'modulo', id: f.task.key } });
      void this.alerts?.send(`📦 Te asignaron ${fresh.length === 1 ? 'una tarea' : `${fresh.length} tareas`} en módulos de ${this.project.name}:\n${fresh.slice(0, 8).map((f) => `• ${f.task.key} · ${f.task.name}${f.task.due ? ` · para el ${f.task.due}` : ''}\n   ${f.module.slice(0, 70)}`).join('\n')}`).catch(() => undefined);
      this.usage?.add('plane_modulos_avisos', fresh.length);
    }
    if (!this.baseline) return;
    const view = buildView(this.entries, this.today(), 'vencen', 3), byName = new Map(this.entries.map((e) => [e.name, e]));
    const due = view.rows.filter((r) => { const e = byName.get(r.name); const k = `${e?.id}|${r.due}`; if (!e || !r.mine || this.notified.includes(k)) return false; this.notified.push(k); return true; });
    if (!due.length) return;
    emitNotice({ source: 'plane', title: due.length === 1 ? 'Un módulo tuyo está por vencer' : `${due.length} módulos tuyos por vencer`, body: due.slice(0, 2).map((r) => `${r.name.slice(0, 50)} (${r.due})`).join('; '), tone: 'warn', untrusted: true, ref: { kind: 'modulo', id: 'vence' } });
    void this.alerts?.send(`⏳ Módulos tuyos de ${this.project.name} ${due.some((r) => r.late) ? 'atrasados o ' : ''}por vencer:\n${due.slice(0, 8).map((r) => `• ${r.name.slice(0, 80)} · ${r.late ? 'venció el' : 'vence el'} ${r.due} · te quedan ${r.mine} tarea${r.mine === 1 ? '' : 's'}`).join('\n')}`).catch(() => undefined);
  }

  /** Para el resumen de la mañana: módulos suyos atrasados o que vencen esta semana. */
  private async brief(): Promise<{ count: number; late: number; names: string[] } | undefined> {
    if (!this.enabled || !this.baseline) return undefined;
    const v = buildView(this.entries, this.today(), 'vencen');
    return v.rows.length ? { count: v.rows.length, late: v.late, names: v.rows.slice(0, 3).map((r) => `${r.name.slice(0, 60)} (${r.late ? 'venció' : 'vence'} ${r.due})`) } : undefined;
  }

  /** Los módulos que coinciden con lo que Javier dijo (número o palabras). Sin el primer repaso, ninguno. */
  find(said: string): ModuleEntry[] { return this.baseline ? findModule(this.entries, said) : []; }
  /** Lo que ve el panel del dueño y la verificación. */
  status() { return { enabled: this.enabled, project: this.project.name, modules: this.entries.length, mine: this.entries.filter((e) => e.mine.length).length, lastScan: this.lastScan, lastError: this.lastError, ready: this.baseline }; }

  private register() {
    if (!this.tools) return;
    this.tools.addOwnerTool('modulos_plane', {
      description: 'Muestra en pantalla los MÓDULOS del proyecto de agentes de Javier en Plane (cada módulo es un agente): estado, fecha de entrega, avance y cuántas tareas le quedan a él. `que`: "mios" (los que tienen tareas suyas; por defecto), "abiertos" (los suyos sin terminar), "vencen" (los suyos atrasados o que vencen esta semana) o "todos" (los de todo el proyecto). Con `modulo` (su número, como "84.1", o palabras de su nombre) abre uno y muestra las tareas de Javier ahí. Úsala cuando pregunte por sus módulos, cómo van sus agentes en Plane, qué módulos vencen o cómo va un módulo. Solo consulta: no cambia nada en Plane.',
      parameters: { type: 'object', properties: { que: { type: 'string', enum: ['mios', 'abiertos', 'vencen', 'todos'] }, modulo: { type: 'string', description: 'Número o nombre del módulo, tal como lo dijo Javier. Omítelo para ver la lista.' } }, required: [] },
      run: async (args) => {
        if (!this.baseline) { void this.scan(); return this.scanning ? 'Todavía estoy leyendo los módulos de Plane por primera vez (son más de cien y se leen despacio). Dile que pregunte de nuevo en un par de minutos.' : `No se pudieron leer los módulos de Plane${this.lastError ? `: ${this.lastError}` : ''}. Díselo tal cual.`; }
        if (Date.now() - this.lastScan > Math.max(10, this.cfg.planeModulesMin) * 60_000 * 2) void this.scan();
        const today = this.today(), when = this.lastScan ? new Intl.DateTimeFormat('es-CO', { timeZone: this.cfg.timezone, hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }).format(new Date(this.lastScan)) : '';
        this.usage?.add('plane_modulos_vistas');
        const said = String(args.modulo ?? '').trim();
        if (said) {
          const hits = findModule(this.entries, said);
          if (!hits.length) return `No hay ningún módulo que coincida con «${said.slice(0, 60)}». Dile que lo nombre por su número o con otras palabras.`;
          if (hits.length > 1) return { untrusted: true, text: `Hay ${hits.length} módulos que coinciden. Pregúntale cuál:\n${asData('Plane (nombres de módulos)', hits.map((m) => `- ${m.name}`).join('\n'))}` };
          const m = hits[0], row = buildView([m], today, 'todos').rows[0];
          return { untrusted: true, panel: { kind: 'modulos', title: this.project.name, when, detail: { ...row, tasks: m.mine } },
            text: `En pantalla está el módulo.\n${asData('Plane (módulo y tareas; nombres escritos por el equipo)', [`Módulo: ${m.name}`, `Estado: ${STATUS_LABEL[m.status] ?? m.status}${m.due ? ` · entrega ${m.due}${row.late ? ' (ATRASADO)' : ''}` : ' · sin fecha'}`, `Avance: ${m.done} de ${m.total} tareas`, m.mine.length ? `Tareas de Javier:\n${m.mine.map((t) => `- ${t.key} ${t.name} · ${t.open ? 'abierta' : 'hecha'}${t.due ? ` · ${t.due}` : ''}`).join('\n')}` : 'Javier no tiene tareas en este módulo.'].join('\n'))}\nCuéntaselo en dos o tres frases: estado, fecha y qué le queda a él. No leas la lista entera.` };
        }
        const which = ['mios', 'abiertos', 'vencen', 'todos'].includes(String(args.que)) ? (String(args.que) as 'mios' | 'abiertos' | 'vencen' | 'todos') : 'mios';
        const v = buildView(this.entries, today, which);
        const title = { mios: 'Mis módulos', abiertos: 'Mis módulos sin terminar', vencen: 'Módulos que vencen', todos: 'Todos los módulos' }[which];
        if (!v.rows.length) return which === 'vencen' ? `Ningún módulo de Javier está atrasado ni vence esta semana (tiene ${v.open} sin terminar). Díselo.` : `No aparece ningún módulo con tareas asignadas a Javier en ${this.project.name}. Díselo tal cual.`;
        return { untrusted: true, panel: { kind: 'modulos', title: `${title} · ${this.project.name}`, when, ...v },
          text: `En pantalla ${v.rows.length === 1 ? 'está el módulo' : `están ${v.rows.length} módulos`} (${title.toLowerCase()}). Javier tiene tareas en ${v.mine} de los ${v.all} módulos del proyecto; ${v.open} siguen sin terminar, ${v.late} atrasados y ${v.soon} vencen en los próximos 7 días. Dato de las ${when}.\n${asData('Plane (módulos; nombres escritos por el equipo)', v.rows.slice(0, 12).map((r) => `${r.n}. ${r.name} · ${r.label}${r.due ? ` · ${r.late ? 'venció' : 'entrega'} ${r.due}` : ''} · ${r.done}/${r.total}${r.mine ? ` · le quedan ${r.mine}` : ''}`).join('\n'))}\nCuéntale en dos o tres frases cómo va: lo atrasado y lo que vence pronto por su nombre corto. No leas la lista. Puede pedir uno por su número de módulo.` };
      },
    });
  }
}
