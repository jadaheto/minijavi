/**
 * Tarjeta en pantalla para lo que devuelve una conexion (n8n, Notion…). La arma el SERVIDOR con lo que ya paso la
 * revision de lo leido; el modelo no escribe nada de ella. Si la respuesta trae una lista, sale numerada; si es un solo
 * objeto, sale como ficha; si no se entiende la forma, no hay tarjeta (el avatar igual lo dice).
 *
 * Todo texto se limpia y se recorta: lo que hay dentro lo escribio un tercero y solo se muestra, nunca se interpreta.
 */
export type CardItem = { n: number; title: string; detail: string; tag?: string; tone?: 'ok' | 'off' | 'warn' };
export type CardField = { k: string; v: string };
export type CxCard = {
  kind: 'conexion'; app: string; color: string; title: string; /** Qué se consultó (nombre de la herramienta, legible). */ what?: string;
  items?: CardItem[]; total?: number; cut?: boolean;
  open?: { n?: number; of?: number; title: string; tag?: string; tone?: CardItem['tone']; fields: CardField[] };
};
/** Lo que la sesion guarda para poder abrir un elemento despues, sin volver a consultar. */
export type CxCardState = { slug: string; app: string; color: string; title: string; tool: string; rows: Record<string, unknown>[]; index: number; cut: boolean; at: number };

const CUT = '[... resultado recortado]';
const clean = (v: unknown, max: number) => { const s = String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim(); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const scalar = (v: unknown) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/**
 * Lee JSON aunque venga cortado (las respuestas se recortan a 7.000 caracteres): cierra lo que quedo abierto despues del
 * ultimo elemento completo. Devuelve `cut` si hubo que reparar.
 */
export function parseLoose(raw: string): { value: unknown; cut: boolean } | undefined {
  let text = String(raw ?? '').trim(), cut = false;
  if (text.endsWith(CUT)) { text = text.slice(0, -CUT.length).trim(); cut = true; }
  const start = text.search(/[[{]/);
  if (start < 0) return undefined;
  text = text.slice(start);
  try { return { value: JSON.parse(text), cut }; } catch { /* cortado o con texto alrededor: se repara abajo */ }
  const stack: string[] = []; let inStr = false, esc = false, good = -1, goodStack: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') { if (stack.pop() !== c) break; good = i; goodStack = [...stack]; if (!stack.length) break; }
  }
  if (good < 0) return undefined;
  try { return { value: JSON.parse(text.slice(0, good + 1) + goodStack.reverse().join('')), cut: true }; } catch { return undefined; }
}

/** La lista mas larga de objetos que haya en la respuesta (hasta tres niveles), o el objeto mismo si no hay lista. */
export function findRows(value: unknown): { rows: Record<string, unknown>[]; single: boolean } | undefined {
  let best: Record<string, unknown>[] = [];
  const walk = (v: unknown, depth: number) => {
    if (Array.isArray(v)) { const objs = v.filter(isObj); if (objs.length > best.length && objs.length >= v.length / 2) best = objs; if (depth < 3) for (const x of v.slice(0, 5)) walk(x, depth + 1); }
    else if (isObj(v) && depth < 3) for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(value, 0);
  if (best.length >= 2) return { rows: best.slice(0, 60), single: false };
  if (best.length === 1) return { rows: best, single: true };
  return isObj(value) && Object.values(value).some(scalar) ? { rows: [value], single: true } : undefined;
}

const TITLE_KEYS = ['name', 'title', 'resourceName', 'displayName', 'subject', 'summary', 'label', 'workflowName', 'fullName', 'key', 'identifier'];
const STATE_KEYS = ['status', 'state', 'stage', 'action', 'priority'];
const DETAIL_KEYS = ['description', 'status', 'state', 'action', 'type', 'category', 'owner', 'assignee', 'project', 'updatedAt', 'updated_at', 'at', 'date', 'dueDate', 'startedAt', 'createdAt', 'created_at', 'nodeCount', 'triggerCount'];
/** Nombres de campo y valores frecuentes, dichos en español. Lo que no esta aqui se muestra tal cual. */
const LABEL: Record<string, string> = { name: 'Nombre', title: 'Título', description: 'Descripción', status: 'Estado', state: 'Estado', action: 'Acción', type: 'Tipo', category: 'Categoría', owner: 'Dueño', assignee: 'Responsable', project: 'Proyecto',
  updatedAt: 'Actualizado', updated_at: 'Actualizado', createdAt: 'Creado', created_at: 'Creado', at: 'Fecha', date: 'Fecha', dueDate: 'Vence', startedAt: 'Empezó', stoppedAt: 'Terminó', active: 'Activo', nodeCount: 'Nodos', triggerCount: 'Disparadores', id: 'Id', mode: 'Modo', priority: 'Prioridad', tags: 'Etiquetas', url: 'Dirección' };
const WORD: Record<string, string> = { saved: 'guardado', created: 'creado', published: 'publicado', unpublished: 'despublicado', deleted: 'borrado', updated: 'actualizado', success: 'correcto', error: 'con error', failed: 'falló', running: 'en curso', waiting: 'en espera', canceled: 'cancelado', active: 'activo', inactive: 'inactivo', done: 'hecho', open: 'abierto', closed: 'cerrado', workflow: 'flujo', true: 'sí', false: 'no' };

const pick = (row: Record<string, unknown>, keys: string[]) => { for (const k of keys) { const v = row[k]; if (scalar(v) && String(v).trim()) return k; } return ''; };
/** Un valor para mostrar: fechas ISO cortas, palabras frecuentes en español, listas cortas unidas; objetos anidados no. */
function show(key: string, v: unknown): string {
  if (Array.isArray(v)) return clean(v.filter(scalar).slice(0, 6).join(', '), 120);
  if (isObj(v)) { const k = pick(v, TITLE_KEYS); return k ? clean(v[k], 80) : ''; }
  if (!scalar(v)) return '';
  const s = String(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]} ${iso[4]}:${iso[5]}`;
  if (/^https?:\/\//i.test(s)) return ''; // las direcciones no se muestran ni se dicen
  if (key === 'nodeCount') return `${s} nodos`;
  if (key === 'triggerCount') return `${s} ${s === '1' ? 'disparador' : 'disparadores'}`;
  return clean(WORD[s.toLowerCase()] ?? s, 140);
}
function tagOf(row: Record<string, unknown>): { tag?: string; tone?: CardItem['tone'] } {
  if (typeof row.active === 'boolean') return row.active ? { tag: 'Activo', tone: 'ok' } : { tag: 'Inactivo', tone: 'off' };
  if (typeof row.archived === 'boolean' && row.archived) return { tag: 'Archivado', tone: 'off' };
  const k = pick(row, STATE_KEYS); if (!k) return {};
  const raw = String(row[k]).toLowerCase(), text = show(k, row[k]);
  const tone = /error|fail|cancel/.test(raw) ? 'warn' : /success|done|published|active|closed/.test(raw) ? 'ok' : undefined;
  return text ? { tag: text.charAt(0).toUpperCase() + text.slice(1, 24), tone } : {};
}
function itemOf(row: Record<string, unknown>, n: number): CardItem {
  const tk = pick(row, TITLE_KEYS) || pick(row, ['id']), t = tagOf(row), used = new Set([tk, ...STATE_KEYS, 'active', 'archived']);
  const bits: string[] = [];
  for (const k of DETAIL_KEYS) { if (bits.length >= 3 || used.has(k) || !(k in row)) continue; const v = show(k, row[k]); if (v) { bits.push(v); used.add(k); } }
  if (isObj(row.detail) && bits.length < 3) for (const k of ['nodeCount', 'versionName']) { const v = show(k, row.detail[k]); if (v && bits.length < 3) bits.push(v); }
  return { n, title: clean(tk ? row[tk] : `Elemento ${n}`, 90) || `Elemento ${n}`, detail: clean(bits.join(' · '), 150), ...t };
}
/** La ficha de un elemento: sus campos sencillos, con nombre en español cuando se conoce. Hasta 12. */
export function fieldsOf(row: Record<string, unknown>): CardField[] {
  const out: CardField[] = [], tk = pick(row, TITLE_KEYS);
  const add = (k: string, v: unknown) => { if (out.length >= 12 || k === tk) return; const s = show(k, v); if (s) out.push({ k: clean(LABEL[k] ?? k.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(), 28), v: s }); };
  for (const [k, v] of Object.entries(row)) if (!isObj(v) && !/^(id|_id|uuid)$|Id$/.test(k)) add(k, v); // los códigos internos no se muestran
  for (const [k, v] of Object.entries(row)) if (isObj(v)) for (const [k2, v2] of Object.entries(v).slice(0, 6)) if (scalar(v2)) add(k2, v2);
  return out;
}

const toolTitle = (tool: string) => clean(tool.replace(/^[a-z0-9]+[-_](?=(search|list|get|find|fetch|query))/i, '').replace(/[_-]+/g, ' '), 40);

/** Arma la tarjeta y el estado para abrir elementos. `undefined` = no hay nada que mostrar. */
export function buildCard(o: { app: string; color: string; slug: string; tool: string; raw: string }): { card: CxCard; state: CxCardState } | undefined {
  const parsed = parseLoose(o.raw); if (!parsed) return undefined;
  const found = findRows(parsed.value); if (!found) return undefined;
  const app = clean(o.app, 40), color = /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : '#5b6472', title = toolTitle(o.tool);
  const state: CxCardState = { slug: o.slug, app, color, title, tool: o.tool, rows: found.rows, index: found.single ? 0 : -1, cut: parsed.cut, at: Date.now() };
  if (found.single) { const card = openCard(state, 1); return card ? { card, state } : undefined; }
  const items = found.rows.slice(0, 12).map((r, i) => itemOf(r, i + 1));
  return { card: { kind: 'conexion', app, color, title: app, what: title, items, total: found.rows.length, cut: parsed.cut }, state };
}
/** La tarjeta de la lista otra vez (para «vuelve a la lista»). */
export function listCard(s: CxCardState): CxCard {
  return { kind: 'conexion', app: s.app, color: s.color, title: s.app, what: s.title, items: s.rows.slice(0, 12).map((r, i) => itemOf(r, i + 1)), total: s.rows.length, cut: s.cut };
}
/** La ficha del elemento n (1 = el primero). */
export function openCard(s: CxCardState, n: number): CxCard | undefined {
  const row = s.rows[n - 1]; if (!row) return undefined;
  const it = itemOf(row, n), fields = fieldsOf(row);
  if (!fields.length && !it.detail) return undefined;
  return { kind: 'conexion', app: s.app, color: s.color, title: s.app, what: s.title, open: { ...(s.rows.length > 1 ? { n, of: s.rows.length } : {}), title: it.title, tag: it.tag, tone: it.tone, fields } };
}
/** El elemento n como texto para el modelo (dato de terceros: lo envuelve quien llama). */
export function rowText(s: CxCardState, n: number): string {
  const row = s.rows[n - 1]; if (!row) return '';
  return clean(JSON.stringify(row), 1800);
}
