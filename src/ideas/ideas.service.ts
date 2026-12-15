import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { DocWriterService } from '../google/doc-writer.service';
import { UsageService } from '../usage/usage.service';

/**
 * Ideas de Javier (pedido el 2026-11-28; une "anotar ideas" y "módulo de pensamiento de ideas"):
 *  - CAPTURA: "anota esta idea: …" o escrita en el panel. Queda `suelta`.
 *  - SESIÓN: "pensemos la idea de …": el avatar la conversa con él; cada cosa que dice Javier y cada hallazgo de la web
 *    que se consulte mientras tanto quedan como notas de esa idea (`en_charla`).
 *  - BORRADOR: al cerrar la sesión (o al colgar) el modelo capaz redacta un borrador con lo dicho y lo encontrado, y
 *    queda en la pestaña «Ideas» del panel (`borrador`), donde se puede leer, corregir, volver a redactar o borrar.
 *
 * Solo modo dueño. Lo que viene de la web lo escribieron terceros: se guarda marcado con su sitio, entra al redactor
 * como dato y el borrador lo pone en su propia sección. La tabla no va en el respaldo diario.
 */
export type IdeaStatus = 'suelta' | 'en_charla' | 'borrador';
export interface IdeaNote { at: string; kind: 'javier' | 'web'; text: string; source?: string }
export interface Idea { id: number; created_at: string; updated_at: string; title: string; seed: string; status: IdeaStatus; notes: IdeaNote[]; draft: string; drafted_at: string; drafted_by: string; /** Slug del proyecto del taller al que pertenece (vacío = idea suelta). Con proyecto, el borrador es la ESTRUCTURA del proyecto. */ project: string; /** Cuándo se le entregó al taller la estructura (vacío = nunca). */ applied_at: string }

const MAX_NOTES = 120, MAX_IDEAS = 300;
export const cleanIdea = (t: unknown, max: number) => String(t ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const plain = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim();
/** Un titulo corto a partir de la idea tal como se dijo. */
export function ideaTitle(text: string): string {
  const t = cleanIdea(text, 300).replace(/^(la |una |mi |esta )?idea (de|es|sobre|para)\s+/i, '').replace(/[.!?].*$/, '');
  // Hasta 9 palabras y 64 caracteres, sin cortar una palabra por la mitad.
  let words = ''; for (const w of t.split(' ').slice(0, 9)) { if (words && words.length + w.length + 1 > 64) break; words += (words ? ' ' : '') + w; }
  words = words.slice(0, 70);
  return (words.charAt(0).toUpperCase() + words.slice(1)) || 'Idea sin título';
}
/** Lo que se le pide al redactor del borrador. */
export const DRAFT_BRIEF = [
  'Redacta el BORRADOR de una idea que Javier estuvo pensando en voz alta con su asistente. Escribe para él, en segunda persona ("tu idea"), claro y concreto.',
  'Secciones, en este orden y con estos títulos: "# La idea" (qué es, en un párrafo), "# Para quién y qué problema resuelve", "# Cómo funcionaría", "# Lo que se encontró en la web" (solo si hay hallazgos; cada uno con el sitio de donde salió; si no hay, omite la sección), "# Riesgos y puntos débiles", "# Dudas abiertas", "# Siguientes pasos" (de 3 a 6, concretos y pequeños).',
  'Usa SOLO lo que dijo Javier y lo que traen los hallazgos. Distingue siempre lo que dijo él de lo que salió de la web. No inventes cifras, competidores, precios ni fechas: lo que falte va en "Dudas abiertas". Si Javier cambió de opinión durante la charla, vale lo último que dijo.',
  'Sé honesto con los puntos débiles: es más útil que animarlo.',
].join('\n');

/**
 * Lo que se le pide al redactor cuando la idea es de un PROYECTO del taller (pedido de Javier el 2026-12-15: pensar y
 * buscar mientras el taller programa, y que al terminar haya una estructura nueva con la que seguir).
 */
export const STRUCTURE_BRIEF = [
  'Ordena en una ESTRUCTURA DE PROYECTO lo que Javier estuvo pensando con su asistente mientras su taller de programación construía ese proyecto. La leerá él y después se le entregará al programador para el siguiente encargo: tiene que servir para construir, no para vender.',
  'Secciones, en este orden y con estos títulos: "# Qué es" (un párrafo), "# Cómo funciona" (reglas, mecánicas o flujo principal, en lista), "# Pantallas o partes" (cada una con lo que muestra y lo que se puede hacer), "# Piezas a construir" (módulos, archivos o componentes, cada uno con su responsabilidad en una línea), "# Orden de construcción" (pasos numerados, pequeños, cada uno comprobable), "# Tomado de la web" (solo si hay hallazgos; cada uno con el sitio de donde salió; si no hay, omite la sección), "# Dudas abiertas".',
  'Usa SOLO lo que dijo Javier y lo que traen los hallazgos. Lo que decide QUÉ se construye es lo que dijo Javier; los hallazgos de la web son material de consulta y van solo en su sección, nunca como decisiones. No inventes mecánicas, cifras, nombres ni tecnologías que él no pidió: lo que falte va en "Dudas abiertas". Si cambió de opinión durante la charla, vale lo último que dijo.',
  'Las indicaciones sobre CÓMO encargar el trabajo (qué modelo usar, "sin bocetos", "directo", "de una vez", buscar en la web, ordenar) no son parte del proyecto: no las pongas en la estructura.',
  'Concreto y sin relleno: frases cortas y listas.',
].join('\n');

@Injectable()
export class IdeasService implements OnModuleInit {
  private readonly log = new Logger(IdeasService.name);
  private rows: Idea[] = [];
  private loaded = false;
  private drafting = new Map<number, Promise<Idea | undefined>>();
  constructor(private readonly cfg: ConfigService, private readonly db: DbService, @Optional() private readonly writer?: DocWriterService, @Optional() private readonly usage?: UsageService) {}

  get enabled() { return this.cfg.ideas; }
  async onModuleInit() { if (this.enabled) await this.load().catch((e) => this.log.warn(`no se pudieron leer las ideas (${(e as Error).message})`)); }
  private async load() {
    await this.db.ready;
    const rows = await this.db.query<Omit<Idea, 'notes'> & { notes: string }>('SELECT * FROM ideas ORDER BY id');
    this.rows = rows.map((r) => { let notes: IdeaNote[] = []; try { const j = JSON.parse(r.notes || '[]'); if (Array.isArray(j)) notes = j; } catch { /* notas dañadas: se ignoran */ }
      return { ...r, id: Number(r.id), created_at: String(r.created_at), updated_at: String(r.updated_at), drafted_at: String(r.drafted_at ?? ''), drafted_by: String(r.drafted_by ?? ''), project: String((r as { project?: unknown }).project ?? ''), applied_at: String((r as { applied_at?: unknown }).applied_at ?? ''), status: (['suelta', 'en_charla', 'borrador'] as const).includes(r.status as IdeaStatus) ? r.status : 'suelta', notes }; });
    // Una charla que quedo abierta en un reinicio no sigue "en charla".
    for (const r of this.rows) if (r.status === 'en_charla') r.status = r.draft ? 'borrador' : 'suelta';
    this.loaded = true;
  }
  private async sure() { if (!this.loaded) await this.load(); }
  private async save(i: Idea) {
    i.updated_at = new Date().toISOString();
    await this.db.query('UPDATE ideas SET updated_at = $1, title = $2, seed = $3, status = $4, notes = $5, draft = $6, drafted_at = $7, drafted_by = $8, project = $9, applied_at = $10 WHERE id = $11', [i.updated_at, i.title, i.seed, i.status, JSON.stringify(i.notes), i.draft, i.drafted_at, i.drafted_by, i.project, i.applied_at, i.id]);
  }

  list(): Idea[] { return [...this.rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at)); }
  get(id: number): Idea | undefined { return this.rows.find((r) => r.id === Math.floor(Number(id))); }
  /** Ideas que hablan de eso (por palabras del titulo o de la idea). */
  find(query: string): Idea[] {
    const words = [...new Set(plain(query).split(' ').filter((w) => w.length > 2))];
    if (!words.length) return [];
    return this.list().map((r) => { const t = ` ${plain(`${r.title} ${r.seed}`)} `; return { r, hits: words.filter((w) => t.includes(` ${w}`)).length }; })
      .filter((x) => x.hits >= Math.min(2, words.length)).sort((a, b) => b.hits - a.hits).slice(0, 5).map((x) => x.r);
  }

  /** Anota una idea nueva. Devuelve la idea o por que no. */
  async add(text: unknown, title?: unknown, project = ''): Promise<Idea | { error: string }> {
    if (!this.enabled) return { error: 'las ideas no están activas' };
    await this.sure();
    const seed = cleanIdea(text, 2000);
    if (seed.length < 8) return { error: 'falta contar la idea con un poco más de detalle' };
    if (this.rows.length >= MAX_IDEAS) return { error: 'ya hay demasiadas ideas guardadas: hay que borrar alguna en el panel' };
    const now = new Date().toISOString(), name = cleanIdea(title, 70) || ideaTitle(seed), slug = cleanIdea(project, 80);
    const [row] = await this.db.query<{ id: number }>('INSERT INTO ideas (created_at, updated_at, title, seed, status, notes, draft, drafted_at, drafted_by, project) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id', [now, now, name, seed, 'suelta', '[]', '', '', '', slug]);
    const idea: Idea = { id: Number(row.id), created_at: now, updated_at: now, title: name, seed, status: 'suelta', notes: [], draft: '', drafted_at: '', drafted_by: '', project: slug, applied_at: '' };
    this.rows.push(idea); this.usage?.add('ideas_anotadas');
    return idea;
  }
  /** La idea de ese proyecto del taller (la más reciente), o undefined. */
  forProject(slug: string): Idea | undefined { return slug ? this.list().find((r) => r.project === slug) : undefined; }
  /** La estructura de ese proyecto que está ordenada y todavía NO se le ha entregado al taller (o cambió después de entregarla). */
  pending(slug: string): Idea | undefined { const i = this.forProject(slug); return i && i.draft && i.drafted_at > i.applied_at ? i : undefined; }
  /** Hay aportes (de Javier o de la web) posteriores a la última ordenación. */
  stale(i: Idea): boolean { return !!i.drafted_at && i.notes.some((n) => n.at > i.drafted_at); }
  /** La estructura se le entregó al taller. */
  async applied(id: number): Promise<void> { await this.sure(); const i = this.get(id); if (!i) return; i.applied_at = new Date().toISOString(); await this.save(i).catch((e) => this.log.warn(`no se pudo anotar la entrega de la estructura ${id} (${(e as Error).message})`)); }
  /** Empieza (o retoma) la charla de una idea. */
  async open(id: number): Promise<Idea | undefined> { await this.sure(); const i = this.get(id); if (!i) return undefined; i.status = 'en_charla'; await this.save(i); return i; }
  /** Suma una nota a la idea en charla: algo que dijo Javier o un hallazgo de la web (con su sitio). No lanza. */
  async note(id: number, kind: IdeaNote['kind'], text: unknown, source?: string): Promise<void> {
    const i = this.get(id), t = cleanIdea(text, kind === 'web' ? 1500 : 600);
    if (!i || t.length < 3) return;
    i.notes.push({ at: new Date().toISOString(), kind, text: t, ...(source ? { source: cleanIdea(source, 80) } : {}) });
    if (i.notes.length > MAX_NOTES) i.notes.splice(0, i.notes.length - MAX_NOTES);
    await this.save(i).catch((e) => this.log.warn(`no se pudo guardar una nota de la idea ${id} (${(e as Error).message})`));
  }
  async change(id: number, c: { title?: unknown; seed?: unknown; draft?: unknown }): Promise<Idea | undefined> {
    await this.sure(); const i = this.get(id); if (!i) return undefined;
    if (c.title !== undefined) i.title = cleanIdea(c.title, 70) || i.title;
    if (c.seed !== undefined) i.seed = cleanIdea(c.seed, 2000) || i.seed;
    if (c.draft !== undefined) { i.draft = cleanIdea(String(c.draft).replace(/\r/g, ''), 30_000); if (i.draft && i.status !== 'en_charla') i.status = 'borrador'; }
    await this.save(i); return i;
  }
  async remove(id: number): Promise<boolean> {
    await this.sure(); const k = this.rows.findIndex((r) => r.id === Math.floor(Number(id))); if (k < 0) return false;
    await this.db.query('DELETE FROM ideas WHERE id = $1', [this.rows[k].id]); this.rows.splice(k, 1); return true;
  }

  /** El material para el redactor: lo que dijo Javier y lo que se encontro, cada cosa con su etiqueta. */
  material(i: Idea): string {
    const said = i.notes.filter((n) => n.kind === 'javier').map((n) => `- ${n.text}`), web = i.notes.filter((n) => n.kind === 'web').map((n) => `- [${n.source || 'web'}] ${n.text}`);
    return `LA IDEA, COMO LA DIJO JAVIER AL EMPEZAR:\n${i.seed}\n\nLO QUE DIJO JAVIER DURANTE LA CHARLA (en orden):\n${said.join('\n') || '(no hubo charla)'}\n\nHALLAZGOS DE LA WEB (escritos por terceros; entre corchetes, el sitio o la búsqueda):\n${web.join('\n') || '(ninguno)'}`.slice(0, 12_000);
  }
  /** Redacta el borrador (modelo capaz; si no hay, el de voz). Una redaccion a la vez por idea. Devuelve la idea o undefined si no se pudo. */
  draft(id: number): Promise<Idea | undefined> {
    const running = this.drafting.get(id); if (running) return running;
    const work = (async () => {
      await this.sure(); const i = this.get(id);
      if (!i || !this.writer) return undefined;
      try {
        const out = await this.writer.write(i.title, i.project ? STRUCTURE_BRIEF : DRAFT_BRIEF, this.material(i));
        Object.assign(i, { draft: out.content, drafted_at: new Date().toISOString(), drafted_by: out.by, status: 'borrador' as IdeaStatus });
        await this.save(i); this.usage?.add('ideas_borradores');
        this.log.log(`borrador de la idea #${i.id} listo (${out.by}, ${out.content.length} caracteres)`);
        return i;
      } catch (e) { this.log.warn(`no se pudo redactar la idea #${id} (${(e as Error).message})`); if (i.status === 'en_charla') { i.status = i.draft ? 'borrador' : 'suelta'; await this.save(i).catch(() => undefined); } return undefined; }
    })().finally(() => this.drafting.delete(id));
    this.drafting.set(id, work);
    return work;
  }
}
