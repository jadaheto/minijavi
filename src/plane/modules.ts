/**
 * Módulos de Plane (pedido por Javier el 2026-12-25): en su proyecto de agentes ADK cada módulo es un agente. Aquí va lo
 * que no toca la red: leer las respuestas, decidir cuáles módulos son de Javier y ordenarlos. Solo lectura.
 * Forma vista ese día con el MCP de Plane (proyecto SERVAGENT):
 *  - list_modules -> {total_count, next_cursor, results: [{id, name, description?, status: backlog | planned | in-progress |
 *    paused | completed | cancelled, start_date?, target_date?, total_issues, completed_issues}]}. No trae de quién es.
 *  - list_module_work_items -> {total_count, next_cursor?, results: [{id, sequence_id, name, state, priority, assignees[],
 *    target_date?, completed_at?}]}. El filtro por asignado de list_work_items NO funciona y las tareas no traen su módulo:
 *    por eso se pregunta módulo por módulo.
 * Un módulo es de Javier si tiene al menos una tarea asignada a él. Nombres y descripciones son texto de terceros.
 */
export interface MyTask { key: string; name: string; open: boolean; due?: string; }
export interface ModuleEntry { id: string; name: string; status: string; start?: string; due?: string; total: number; done: number; sig: string; scanned: number; mine: MyTask[]; }
export interface ModuleRow { n: number; name: string; status: string; label: string; due?: string; late: boolean; soon: boolean; total: number; done: number; pct: number; mine: number; next?: string; }
export interface ModulesView { rows: ModuleRow[]; mine: number; all: number; open: number; late: number; soon: number; }

const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const day = (s: unknown) => { const m = String(s ?? '').match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : undefined; };
const CLOSED = new Set(['completed', 'cancelled']);
export const STATUS_LABEL: Record<string, string> = { backlog: 'Pendiente', planned: 'Planeado', 'in-progress': 'En curso', paused: 'En pausa', completed: 'Terminado', cancelled: 'Cancelado' };
const ORDER: Record<string, number> = { 'in-progress': 0, planned: 1, backlog: 2, paused: 3, completed: 4, cancelled: 5 };

/** La firma de un módulo: si no cambia, sus tareas no se vuelven a pedir (hasta el repaso completo del día). */
export function readModule(raw: any): Omit<ModuleEntry, 'scanned' | 'mine'> | undefined {
  const id = String(raw?.id ?? ''), name = clean(raw?.name, 140);
  if (!/^[0-9a-f-]{20,}$/i.test(id) || !name) return undefined;
  const status = clean(raw?.status, 20).toLowerCase() || 'backlog', total = Math.max(0, Number(raw?.total_issues) || 0), done = Math.max(0, Math.min(total, Number(raw?.completed_issues) || 0));
  const start = day(raw?.start_date), due = day(raw?.target_date);
  return { id, name, status, start, due, total, done, sig: [status, total, done, due ?? ''].join('|') };
}

/** Las tareas de un módulo asignadas a `me`. `groups` = grupo de cada estado (completed, cancelled, started…). */
export function myTasks(items: any[], me: string, groups: Map<string, string>, identifier: string): MyTask[] {
  const out: MyTask[] = [];
  for (const it of items ?? []) {
    if (!Array.isArray(it?.assignees) || !it.assignees.includes(me)) continue;
    const group = groups.get(String(it.state)) ?? '';
    out.push({ key: `${identifier}-${Number(it.sequence_id) || 0}`, name: clean(it.name, 110), open: !CLOSED.has(group) && !it.completed_at, due: day(it.target_date) });
  }
  // Abiertas primero y, entre ellas, la de fecha más cercana.
  return out.sort((a, b) => Number(b.open) - Number(a.open) || (a.due ?? '9999').localeCompare(b.due ?? '9999')).slice(0, 12);
}

const addDays = (d: string, n: number) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/** Lo que se muestra: `which` = mios (con tarea de Javier), abiertos (suyos sin terminar), vencen (suyos atrasados o de esta semana), todos. */
export function buildView(entries: ModuleEntry[], today: string, which: 'mios' | 'abiertos' | 'vencen' | 'todos', soonDays = 7): ModulesView {
  const limit = addDays(today, soonDays);
  const rows = entries.map((m) => {
    const closed = CLOSED.has(m.status), openMine = m.mine.filter((t) => t.open);
    const late = !closed && !!m.due && m.due < today, soon = !closed && !!m.due && m.due >= today && m.due <= limit;
    return { m, closed, row: { n: 0, name: m.name, status: m.status, label: STATUS_LABEL[m.status] ?? m.status, due: m.due, late, soon, total: m.total, done: m.done, pct: m.total ? Math.round((m.done / m.total) * 100) : 0, mine: openMine.length, next: openMine[0] ? `${openMine[0].name}${openMine[0].due ? ` (${openMine[0].due})` : ''}` : undefined } as ModuleRow };
  });
  const mine = rows.filter((r) => r.m.mine.length > 0);
  const pick = which === 'todos' ? rows : which === 'abiertos' ? mine.filter((r) => !r.closed) : which === 'vencen' ? mine.filter((r) => r.row.late || r.row.soon) : mine;
  pick.sort((a, b) => Number(b.row.late) - Number(a.row.late) || Number(b.row.soon) - Number(a.row.soon) || (ORDER[a.m.status] ?? 9) - (ORDER[b.m.status] ?? 9) || (a.m.due ?? '9999').localeCompare(b.m.due ?? '9999') || a.m.name.localeCompare(b.m.name, 'es', { numeric: true }));
  const out = pick.slice(0, 40).map((r, i) => ({ ...r.row, n: i + 1 }));
  return { rows: out, mine: mine.length, all: rows.length, open: mine.filter((r) => !r.closed).length, late: mine.filter((r) => r.row.late).length, soon: mine.filter((r) => r.row.soon).length };
}

/** El módulo que Javier nombró: por su número («84.1»), o por palabras de su nombre. Varios → se devuelven para preguntar. */
export function findModule(entries: ModuleEntry[], said: string): ModuleEntry[] {
  const key = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9.]+/g, ' ').trim();
  const want = key(said); if (!want) return [];
  const num = want.match(/^\d+(\.\d+)?$/)?.[0];
  if (num) { const hits = entries.filter((m) => key(m.name).split(' ')[0].replace(/\.$/, '') === num); if (hits.length) return hits; }
  const words = want.split(' ').filter((w) => w.length > 1);
  return entries.filter((m) => { const k = key(m.name); return words.every((w) => k.includes(w)); }).slice(0, 8);
}
