import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Flujos de n8n que construye el taller. Todo aqui es puro (sin red): limpiar lo que se va a enviar y revisarlo antes.
 *
 * La API de n8n (`POST /api/v1/workflows`) no valida: guarda lo que le llegue. Por eso el servidor revisa la forma antes,
 * quita lo que n8n marca como de solo lectura y NUNCA deja pasar credenciales (las asigna Javier en n8n) ni claves escritas.
 */
export const FLOW_FILE = 'flujo/flujo.json';
export const FLOW_NOTES = 'flujo/PENDIENTES.md';
export const FLOW_MAX_BYTES = 400_000;
export const FLOW_MAX_NODES = 150;

/** Campos de un nodo que la API acepta (esquema leido el 2026-12-21). `credentials` queda fuera a proposito. */
const NODE_FIELDS = ['id', 'name', 'type', 'typeVersion', 'position', 'parameters', 'webhookId', 'disabled', 'notes', 'notesInFlow', 'executeOnce', 'alwaysOutputData', 'retryOnFail', 'maxTries', 'waitBetweenTries', 'onError'];
const SETTINGS_FIELDS = ['saveExecutionProgress', 'saveManualExecutions', 'saveDataErrorExecution', 'saveDataSuccessExecution', 'executionTimeout', 'timezone', 'executionOrder'];
/** Formas de clave conocidas (las mismas familias que revisa el taller antes de publicar en GitHub). */
const SECRETS: [RegExp, string][] = [
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'una clave tipo sk-'], [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'un token de GitHub'], [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'un token de Slack'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'una clave de AWS'], [/\bAIza[0-9A-Za-z_-]{35}\b/, 'una clave de Google'], [/(?<!\d)\d{8,10}:AA[A-Za-z0-9_-]{30,}/, 'un token de Telegram'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'una llave privada'], [/\bBearer\s+[A-Za-z0-9._-]{30,}/, 'un token Bearer escrito'], [/\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\./, 'un token JWT'],
];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export type FlowJson = { name: string; nodes: Record<string, unknown>[]; connections: Record<string, unknown>; settings: Record<string, unknown> };
export type FlowCheck = { ok: boolean; issues: string[]; warnings: string[]; nodes: number; triggers: string[]; types: string[] };

/** El nombre corto de un tipo de nodo: «n8n-nodes-base.httpRequest» → «httpRequest». */
export const shortType = (t: unknown) => text(String(t ?? '').split('.').pop(), 40);
const isTrigger = (t: string) => /trigger$/i.test(t) || /\.(webhook|cron|start|formTrigger|chatTrigger)$/i.test(t);
const isNote = (t: string) => /\.stickyNote$/i.test(t);

/**
 * Deja SOLO lo que la API acepta: nombre, nodos (sin credenciales ni campos extra), conexiones y ajustes conocidos.
 * Sirve para lo que construye el taller y para una plantilla bajada (que trae id, meta, tags, versionId, pinData…).
 */
export function cleanFlow(raw: unknown, name?: string): FlowJson | undefined {
  const src = isObj(raw) && isObj(raw.workflow) && Array.isArray((raw.workflow as Record<string, unknown>).nodes) ? (raw.workflow as Record<string, unknown>) : raw;
  if (!isObj(src) || !Array.isArray(src.nodes)) return undefined;
  const nodes = src.nodes.filter(isObj).slice(0, FLOW_MAX_NODES).map((n) => { const out: Record<string, unknown> = {}; for (const k of NODE_FIELDS) if (n[k] !== undefined) out[k] = n[k]; return out; });
  const settings: Record<string, unknown> = {}; if (isObj(src.settings)) for (const k of SETTINGS_FIELDS) if (src.settings[k] !== undefined) settings[k] = src.settings[k];
  return { name: text(name ?? src.name, 120) || 'Flujo sin nombre', nodes, connections: isObj(src.connections) ? src.connections : {}, settings };
}

/** Revisa la forma de un flujo. `issues` impide importarlo; `warnings` solo se cuentan. No ejecuta ni llama a nada. */
export function checkFlow(raw: unknown): FlowCheck {
  const issues: string[] = [], warnings: string[] = [], triggers: string[] = [], types = new Set<string>();
  if (!isObj(raw)) return { ok: false, issues: ['El archivo no es un objeto JSON con el flujo.'], warnings, nodes: 0, triggers, types: [] };
  if (!text(raw.name, 200)) issues.push('Falta el nombre del flujo ("name").');
  const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  if (!Array.isArray(raw.nodes) || !nodes.length) issues.push('El flujo no tiene nodos ("nodes").');
  if (nodes.length > FLOW_MAX_NODES) issues.push(`El flujo tiene ${nodes.length} nodos; el tope es ${FLOW_MAX_NODES}.`);
  const names = new Set<string>();
  nodes.slice(0, FLOW_MAX_NODES).forEach((n, i) => {
    const at = `nodo ${i + 1}`;
    if (!isObj(n)) { issues.push(`El ${at} no es un objeto.`); return; }
    const name = typeof n.name === 'string' ? n.name.trim() : '', type = typeof n.type === 'string' ? n.type : '';
    const who = name ? `«${text(name, 60)}»` : at;
    if (!name) issues.push(`El ${at} no tiene nombre ("name").`); else if (names.has(name)) issues.push(`Hay dos nodos llamados ${who}: los nombres deben ser únicos (las conexiones van por nombre).`); else names.add(name);
    if (!/^[@A-Za-z0-9/_-]+\.[A-Za-z0-9._-]+$/.test(type)) issues.push(`${who}: el tipo "${text(type, 60)}" no tiene la forma de un nodo de n8n (por ejemplo n8n-nodes-base.httpRequest).`);
    else { types.add(shortType(type)); if (isTrigger(type) && n.disabled !== true) triggers.push(text(name, 60)); }
    if (typeof n.typeVersion !== 'number' || !(n.typeVersion > 0)) issues.push(`${who}: falta "typeVersion" (un número).`);
    if (!Array.isArray(n.position) || n.position.length !== 2 || !n.position.every((x) => typeof x === 'number' && Number.isFinite(x))) issues.push(`${who}: "position" debe ser [x, y].`);
    if (n.parameters !== undefined && !isObj(n.parameters)) issues.push(`${who}: "parameters" debe ser un objeto.`);
    if (n.credentials !== undefined) issues.push(`${who}: trae "credentials". Quítalas: las credenciales las asigna Javier en n8n; anota cuál necesita en ${FLOW_NOTES}.`);
  });
  const conns = isObj(raw.connections) ? raw.connections : undefined;
  if (!conns) issues.push('Falta "connections" (un objeto; vacío si el flujo tiene un solo nodo).');
  else for (const [from, outs] of Object.entries(conns)) {
    if (!names.has(from)) { issues.push(`Las conexiones nombran un nodo que no existe: «${text(from, 60)}».`); continue; }
    if (!isObj(outs)) { issues.push(`Las conexiones de «${text(from, 60)}» no tienen la forma esperada.`); continue; }
    for (const groups of Object.values(outs)) for (const g of Array.isArray(groups) ? groups : []) for (const c of Array.isArray(g) ? g : []) {
      const to = isObj(c) && typeof c.node === 'string' ? c.node : '';
      if (!names.has(to)) issues.push(`«${text(from, 60)}» se conecta a un nodo que no existe: «${text(to, 60)}».`);
    }
  }
  const real = nodes.filter((n) => isObj(n) && !isNote(String(n.type ?? '')));
  if (real.length > 1 && conns) {
    const linked = new Set<string>(Object.keys(conns));
    for (const outs of Object.values(conns)) if (isObj(outs)) for (const groups of Object.values(outs)) for (const g of Array.isArray(groups) ? groups : []) for (const c of Array.isArray(g) ? g : []) if (isObj(c) && typeof c.node === 'string') linked.add(c.node);
    const loose = real.map((n) => String((n as Record<string, unknown>).name ?? '')).filter((n) => n && !linked.has(n));
    if (loose.length) issues.push(`Hay nodos sin ninguna conexión: ${loose.slice(0, 6).map((n) => `«${text(n, 40)}»`).join(', ')}.`);
  }
  if (!triggers.length && real.length) warnings.push('No tiene un nodo disparador activo: habrá que ejecutarlo a mano o agregarle uno.');
  for (const k of ['id', 'active', 'versionId', 'meta', 'tags', 'pinData', 'createdAt', 'updatedAt']) if (raw[k] !== undefined) warnings.push(`Trae "${k}", que n8n no acepta al crear: el servidor lo quita antes de enviarlo.`);
  let body = ''; try { body = JSON.stringify(raw); } catch { issues.push('El flujo no se puede convertir a JSON.'); }
  if (body.length > FLOW_MAX_BYTES) issues.push(`El flujo pesa ${Math.round(body.length / 1000)} KB; el tope es ${FLOW_MAX_BYTES / 1000} KB.`);
  for (const [re, what] of SECRETS) if (re.test(body)) issues.push(`El flujo trae escrito ${what}. Las claves no van en el flujo: se usan credenciales de n8n.`);
  return { ok: !issues.length, issues: issues.slice(0, 20), warnings: warnings.slice(0, 10), nodes: real.length, triggers, types: [...types].slice(0, 30) };
}

/** Lee `flujo/flujo.json` de un proyecto (archivo normal, con tope, sin seguir enlaces). */
export function readFlow(dir: string): { raw?: unknown; error?: string } {
  const file = join(dir, FLOW_FILE);
  try {
    const st = lstatSync(file);
    if (!st.isFile()) return { error: `${FLOW_FILE} no es un archivo normal.` };
    if (st.size > FLOW_MAX_BYTES * 2) return { error: `${FLOW_FILE} es demasiado grande.` };
    return { raw: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (e) { return { error: (e as NodeJS.ErrnoException).code === 'ENOENT' ? `No existe ${FLOW_FILE}.` : `${FLOW_FILE} no es JSON válido: ${text((e as Error).message, 120)}` }; }
}
/** Lo que el taller anoto como pendiente para Javier (credenciales por asignar, datos por completar). Es texto del taller: dato. */
export function readNotes(dir: string): string {
  try { const file = join(dir, FLOW_NOTES), st = lstatSync(file); return st.isFile() && st.size < 20_000 ? readFileSync(file, 'utf8').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, 1500).trim() : ''; } catch { return ''; }
}
/** La comprobacion «flujo de n8n» del taller: el texto que recibe Claude Code si falla. */
export function flowGateOutput(dir: string): { ok: boolean; output: string } {
  const f = readFlow(dir);
  if (f.error) return { ok: false, output: `- ${f.error}` };
  const c = checkFlow(f.raw), notes = readNotes(dir);
  const issues = [...c.issues, ...(notes ? [] : [`Falta ${FLOW_NOTES}: una lista corta de lo que Javier debe hacer en n8n (qué credencial asignar a qué nodo, qué datos completar).`])];
  return issues.length ? { ok: false, output: issues.map((i) => `- ${i}`).join('\n') } : { ok: true, output: `Flujo bien formado: ${c.nodes} nodos${c.triggers.length ? `, disparador ${c.triggers.slice(0, 2).join(' y ')}` : ''}.${c.warnings.length ? ` Avisos: ${c.warnings.join(' ')}` : ''}` };
}

// ---------- F4: cambiar un flujo que ya está en n8n ----------
/** JSON con las claves ordenadas: dos lecturas del mismo flujo dan el mismo texto aunque n8n cambie el orden de los campos. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
export type FlowDiff = { added: string[]; removed: string[]; changed: string[]; wiring: boolean; renamed: boolean; same: boolean };
/** Qué cambia de un flujo a otro, por NOMBRE de nodo. La posición en el lienzo y el id interno no cuentan. */
export function diffFlow(a: FlowJson, b: FlowJson): FlowDiff {
  const key = (n: Record<string, unknown>) => text(n.name, 80), body = (n: Record<string, unknown>) => { const { position: _p, id: _i, ...rest } = n; return canonical(rest); };
  const A = new Map(a.nodes.map((n) => [key(n), n])), B = new Map(b.nodes.map((n) => [key(n), n]));
  const added = [...B.keys()].filter((k) => !A.has(k)), removed = [...A.keys()].filter((k) => !B.has(k));
  const changed = [...B.keys()].filter((k) => A.has(k) && body(A.get(k)!) !== body(B.get(k)!));
  const wiring = canonical(a.connections) !== canonical(b.connections), renamed = a.name !== b.name;
  return { added, removed, changed, wiring, renamed, same: !added.length && !removed.length && !changed.length && !wiring && !renamed && canonical(a.settings) === canonical(b.settings) && canonical(a.nodes) === canonical(b.nodes) };
}
export function diffText(d: FlowDiff): string {
  const part = (label: string, l: string[]) => (l.length ? `${label}: ${l.slice(0, 8).join(', ')}${l.length > 8 ? ` y ${l.length - 8} más` : ''}` : '');
  return [part('entran', d.added), part('salen', d.removed), part('cambian', d.changed), d.wiring ? 'cambian las conexiones' : '', d.renamed ? 'cambia el nombre' : ''].filter(Boolean).join('; ') || (d.same ? 'nada' : 'solo ajustes o posiciones');
}
/** Las credenciales que cada nodo tiene asignadas en n8n (tipo → {id, name}; no son secretos), por nombre de nodo. */
export function nodeCreds(raw: unknown): Map<string, { type: string; credentials: Record<string, unknown> }> {
  const out = new Map<string, { type: string; credentials: Record<string, unknown> }>();
  if (isObj(raw) && Array.isArray(raw.nodes)) for (const n of raw.nodes.filter(isObj)) if (isObj(n.credentials) && Object.keys(n.credentials).length) out.set(text(n.name, 80), { type: String(n.type ?? ''), credentials: n.credentials });
  return out;
}
/** Repone a cada nodo que conserva su nombre y su tipo la credencial que ya tenía en n8n. Los nodos nuevos quedan sin credencial. */
export function withCreds(flow: FlowJson, creds: Map<string, { type: string; credentials: Record<string, unknown> }>): { flow: FlowJson; kept: string[] } {
  const kept: string[] = [];
  const nodes = flow.nodes.map((n) => { const c = creds.get(text(n.name, 80)); if (!c || c.type !== String(n.type ?? '')) return n; kept.push(text(n.name, 80)); return { ...n, credentials: c.credentials }; });
  return { flow: { ...flow, nodes }, kept };
}
