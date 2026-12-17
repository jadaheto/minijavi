import { SUSPECT } from './pipelines';

/**
 * Cola del taller con tope (H6 del arnés, aprobada por Javier el 2026-12-16): el taller puede PROPONER tareas siguientes
 * (líneas «SIGUIENTE: …» de su informe) y Javier puede agregar las suyas. Nada corre sin su «sí»: una propuesta solo pasa a
 * «aprobada» por voz, chat, Telegram o el panel, y las aprobadas corren una tras otra cuando el taller queda libre.
 * Topes: propuestas por encargo, profundidad (una tarea nacida de una propuesta no propone sin fin), pendientes por proyecto
 * y en total, y vencimiento. Vive en DATA_DIR/cola.json (fuera de los proyectos: el taller no la toca).
 */
export type QStatus = 'propuesta' | 'aprobada' | 'en_curso' | 'hecha' | 'fallida' | 'descartada' | 'vencida';
export interface QItem {
  id: number; slug: string; project: string; text: string; origin: 'taller' | 'javier'; depth: number; status: QStatus;
  at: string; decidedAt?: string; via?: string; result?: string; parent?: string;
}
export interface Queue { next: number; items: QItem[] }

export const QUEUE_PROJECT_MAX = 10;   // pendientes (propuestas + aprobadas) por proyecto
export const QUEUE_TOTAL_MAX = 30;     // pendientes en total
export const QUEUE_KEEP_CLOSED = 100;  // historial de las cerradas
const OPEN: QStatus[] = ['propuesta', 'aprobada', 'en_curso'];

const one = (s: unknown, max: number) => String(s ?? '').replace(/<<<|>>>/g, '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export const emptyQueue = (): Queue => ({ next: 1, items: [] });
export const isOpen = (i: QItem) => OPEN.includes(i.status);

/** Las líneas «SIGUIENTE: …» del informe (máx. `max`). Lo que parezca una orden para una IA, o «ninguna», no se guarda. */
export function proposals(summary: string, max = 3): string[] {
  const out: string[] = [];
  for (const m of String(summary ?? '').matchAll(/^[\s\-*•·]*siguientes?\s*:\s*(.+)$/gim)) {
    const t = one(m[1], 300);
    if (t.length >= 10 && !/^(ningun[oa]|nada|no hay|n\/a)\b/i.test(t) && !SUSPECT.test(t) && !out.some((x) => norm(x) === norm(t))) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Valida una tarea que dicta Javier. Devuelve el texto limpio o el motivo del rechazo. */
export function cleanTask(text: unknown): string | { error: string } {
  const t = one(text, 1500);
  if (t.length < 6) return { error: 'falta qué debe hacer la tarea' };
  if (SUSPECT.test(t)) return { error: 'el texto parece una orden para una IA, no una tarea' };
  return t;
}

/** Agrega tareas respetando los topes; lo repetido (misma tarea abierta en el mismo proyecto) no se duplica. */
export function addItems(q: Queue, list: Omit<QItem, 'id' | 'at'>[], now = new Date()): { added: QItem[]; skipped: string[] } {
  const added: QItem[] = [], skipped: string[] = [];
  for (const x of list) {
    const open = q.items.filter(isOpen);
    if (open.some((i) => i.slug === x.slug && norm(i.text) === norm(x.text))) { skipped.push(`repetida: ${x.text.slice(0, 60)}`); continue; }
    if (open.filter((i) => i.slug === x.slug).length >= QUEUE_PROJECT_MAX) { skipped.push(`el proyecto ya tiene ${QUEUE_PROJECT_MAX} tareas pendientes`); continue; }
    if (open.length >= QUEUE_TOTAL_MAX) { skipped.push(`la cola ya tiene ${QUEUE_TOTAL_MAX} tareas pendientes`); continue; }
    const item: QItem = { ...x, id: q.next++, at: now.toISOString() };
    q.items.push(item); added.push(item);
  }
  return { added, skipped };
}

/** Propuestas sin decidir de más de `days` días → vencidas; del historial cerrado quedan las últimas 100. */
export function expire(q: Queue, days: number, now = Date.now()): number {
  let n = 0;
  for (const i of q.items) if (i.status === 'propuesta' && now - Date.parse(i.at) > days * 86_400_000) { i.status = 'vencida'; i.decidedAt = new Date(now).toISOString(); n++; }
  const closed = q.items.filter((i) => !isOpen(i));
  if (closed.length > QUEUE_KEEP_CLOSED) { const drop = new Set(closed.sort((a, b) => (a.decidedAt ?? a.at).localeCompare(b.decidedAt ?? b.at)).slice(0, closed.length - QUEUE_KEEP_CLOSED).map((i) => i.id)); q.items = q.items.filter((i) => !drop.has(i.id)); }
  return n;
}

/** La siguiente aprobada que puede correr: la más antigua, de un proyecto que no esté esperando una decisión de Javier. */
export function nextApproved(q: Queue, blocked: (slug: string) => boolean): QItem | undefined {
  return q.items.filter((i) => i.status === 'aprobada' && !blocked(i.slug)).sort((a, b) => (a.decidedAt ?? a.at).localeCompare(b.decidedAt ?? b.at) || a.id - b.id)[0];
}

export function parseQueue(raw: any): Queue {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return emptyQueue();
  const ok: QStatus[] = ['propuesta', 'aprobada', 'en_curso', 'hecha', 'fallida', 'descartada', 'vencida'];
  const items: QItem[] = raw.items.filter((i: any) => i && Number.isInteger(i.id) && typeof i.slug === 'string' && /^[a-z0-9-]{1,60}$/.test(i.slug) && ok.includes(i.status) && !Number.isNaN(Date.parse(i.at)))
    .map((i: any) => ({ id: i.id, slug: i.slug, project: one(i.project, 80), text: one(i.text, 1500), origin: i.origin === 'javier' ? 'javier' : 'taller', depth: Math.max(0, Math.min(9, Number(i.depth) || 0)), status: i.status, at: String(i.at),
      ...(i.decidedAt ? { decidedAt: String(i.decidedAt) } : {}), ...(i.via ? { via: one(i.via, 20) } : {}), ...(i.result ? { result: one(i.result, 300) } : {}), ...(i.parent ? { parent: one(i.parent, 40) } : {}) }));
  return { next: Math.max(Number(raw.next) || 1, ...items.map((i) => i.id + 1)), items };
}

/** Lo que se le pide a Claude Code al cerrar (solo si todavía puede proponer). */
export const NEXT_RULE = (max: number) => `\n- Si al terminar ves trabajo que convendría hacer DESPUÉS y que este encargo no pidió (algo que quedó pendiente, una mejora clara) y que el taller pueda hacer SOLO, escríbelo en el informe en líneas aparte que empiecen por "SIGUIENTE:" (como mucho ${max}, una tarea concreta por línea, con qué hacer y en qué parte). NO lo hagas ahora: Javier decide si va a la cola. No propongas lo que depende de datos o decisiones de Javier (números, direcciones, precios, confirmar algo con él): eso va en los pendientes del informe. Si no hay nada, no escribas ninguna.\n`;
