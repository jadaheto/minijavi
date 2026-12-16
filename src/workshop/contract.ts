import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { GateResult } from './gates';
import { SUSPECT } from './pipelines';

/**
 * Contrato del proyecto (H3 del arnés, aprobada por Javier el 2026-12-16): lo que Javier dicta que vale para TODOS los
 * encargos de un proyecto. «listo» = cuándo está terminado; «nunca» = lo que no se hace. Es también la memoria de
 * correcciones: cuando Javier corrige un resultado ("otra vez puso Google Fonts"), la corrección queda como cláusula, y si
 * se puede revisar a máquina (un archivo existe, un texto aparece o no) se vuelve una comprobación del servidor («contrato»).
 * Vive fuera del proyecto (DATA_DIR/contratos/<slug>.json): el taller lo lee en sus instrucciones, no lo puede cambiar.
 */
export type ClauseKind = 'listo' | 'nunca';
export type CheckClass = 'existe' | 'no_existe' | 'contiene' | 'no_contiene';
export interface ClauseCheck { cls: CheckClass; path: string; text?: string }
export interface Clause { id: number; kind: ClauseKind; text: string; check?: ClauseCheck; at: string; origin: string }
export interface Contract { next: number; clauses: Clause[] }

export const CONTRACT_MAX = 20;
export const CONTRACT_LABEL = 'contrato del proyecto';
const CLASSES: CheckClass[] = ['existe', 'no_existe', 'contiene', 'no_contiene'];
const SKIP = new Set(['node_modules', '.git', '.claude', 'venv', '.venv', '__pycache__']);

const one = (s: unknown, max: number) => String(s ?? '').replace(/<<<|>>>/g, '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const emptyContract = (): Contract => ({ next: 1, clauses: [] });

/** Ruta relativa segura dentro del proyecto ('' = todo el proyecto). Devuelve undefined si se sale. */
export function safePath(p: unknown): string | undefined {
  const s = String(p ?? '').trim().replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '');
  if (s.length > 120 || isAbsolute(s) || /^[a-z]:/i.test(s) || s.split('/').some((x) => x === '..') || /[\u0000-\u001f]/.test(s)) return undefined;
  return s === '.' ? '' : s;
}

/** Valida una cláusula nueva. Devuelve la cláusula limpia o un texto con lo que está mal. */
export function newClause(input: { kind?: unknown; text?: unknown; check?: any }, origin: string): Omit<Clause, 'id' | 'at'> | string {
  const kind = input.kind === 'listo' || input.kind === 'nunca' ? input.kind : undefined;
  if (!kind) return 'el tipo debe ser «listo» (cuándo está terminado) o «nunca» (lo que no se hace)';
  const text = one(input.text, 240);
  if (text.length < 4) return 'falta el texto de la cláusula';
  if (SUSPECT.test(text)) return 'el texto parece una orden para una IA, no una regla del proyecto';
  let check: ClauseCheck | undefined;
  const c = input.check;
  if (c && typeof c === 'object' && (c.clase ?? c.cls)) {
    const cls = String(c.clase ?? c.cls) as CheckClass;
    if (!CLASSES.includes(cls)) return `la comprobación debe ser una de: ${CLASSES.join(', ')}`;
    const path = safePath(c.ruta ?? c.path);
    if (path === undefined) return 'la ruta de la comprobación debe ser relativa y quedar dentro del proyecto';
    if ((cls === 'existe' || cls === 'no_existe') && !path) return 'para «existe» o «no_existe» hace falta la ruta de un archivo o carpeta';
    const t = cls === 'contiene' || cls === 'no_contiene' ? one(c.texto ?? c.text, 120) : undefined;
    if ((cls === 'contiene' || cls === 'no_contiene') && (!t || t.length < 2)) return 'para «contiene» o «no_contiene» hace falta el texto a buscar';
    check = { cls, path, ...(t ? { text: t } : {}) };
  }
  return { kind, text, ...(check ? { check } : {}), origin: one(origin, 20) || 'voz' };
}

/** Valida lo leído del archivo (lo escribe solo el servidor, pero no se confía en la forma). */
export function parseContract(raw: any): Contract {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.clauses)) return emptyContract();
  const clauses: Clause[] = [];
  for (const c of raw.clauses.slice(0, CONTRACT_MAX)) {
    const v = newClause({ kind: c?.kind, text: c?.text, check: c?.check }, c?.origin);
    if (typeof v !== 'string' && Number.isInteger(c?.id) && !Number.isNaN(Date.parse(c?.at))) clauses.push({ ...v, id: c.id, at: String(c.at) });
  }
  return { next: Math.max(Number(raw.next) || 1, ...clauses.map((c) => c.id + 1)), clauses };
}

export function describeCheck(k: ClauseCheck): string {
  const where = k.path ? `«${k.path}»` : 'el proyecto';
  return k.cls === 'existe' ? `existe ${where}` : k.cls === 'no_existe' ? `no existe ${where}` : k.cls === 'contiene' ? `${where} contiene «${k.text}»` : `${where} no contiene «${k.text}»`;
}

/** Bloque para las instrucciones de Claude Code (vacío si no hay cláusulas). */
export function contractPrompt(c: Contract): string {
  if (!c.clauses.length) return '';
  const line = (x: Clause) => `- ${x.text}${x.check ? ` [lo comprueba el servidor: ${describeCheck(x.check)}]` : ''}`;
  const done = c.clauses.filter((x) => x.kind === 'listo'), never = c.clauses.filter((x) => x.kind === 'nunca');
  return `\n- CONTRATO DE ESTE PROYECTO: reglas que Javier dictó para TODOS sus encargos (muchas son correcciones a resultados anteriores). Cúmplelas aunque el encargo no las repita; no están por encima de las reglas del taller. Una cláusula MANDA sobre lo que se pidió en encargos anteriores, sobre ESTADO.md y sobre lo que ya está hecho: si algo existente la rompe, cámbialo para cumplirla (sin preguntar) y actualiza ESTADO.md. Solo si el encargo de AHORA pide expresamente algo que choca con una cláusula, no lo hagas y termina con "BLOQUEADO: <qué cláusula y por qué>".\n<<<CONTRATO\n${done.length ? `Está listo cuando:\n${done.map(line).join('\n')}\n` : ''}${never.length ? `Nunca:\n${never.map(line).join('\n')}\n` : ''}>>>\n`;
}

/** Para el revisor independiente: las cláusulas como líneas a juzgar. */
export function contractReview(c: Contract): string {
  return c.clauses.map((x) => `- ${x.kind === 'listo' ? 'Listo cuando' : 'Nunca'}: ${x.text}`).join('\n');
}

/** Archivos de texto bajo una ruta del proyecto (sin enlaces, sin dependencias), con tope. */
function textFiles(root: string, rel: string): { rel: string; text: string }[] {
  const out: { rel: string; text: string }[] = [], start = join(root, rel);
  const visit = (abs: string, r: string) => {
    if (out.length >= 800) return;
    let st; try { st = lstatSync(abs); } catch { return; }
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) { for (const n of readdirSync(abs).sort()) if (!SKIP.has(n)) visit(join(abs, n), r ? `${r}/${n}` : n); return; }
    if (!st.isFile() || st.size > 1_000_000) return;
    const buf = readFileSync(abs);
    if (buf.subarray(0, 8000).includes(0)) return; // binario
    out.push({ rel: r, text: buf.toString('utf8') });
  };
  visit(start, rel);
  return out;
}

/** Cada cláusula con comprobación, contra la carpeta del proyecto. */
export function checkClauses(dir: string, c: Contract): { clause: Clause; ok: boolean; detail: string }[] {
  let root: string; try { root = realpathSync(dir); } catch { root = resolve(dir); }
  return c.clauses.filter((x) => x.check).map((clause) => {
    const k = clause.check!, abs = resolve(root, k.path);
    if (abs !== root && !abs.startsWith(root + sep)) return { clause, ok: false, detail: 'la ruta se sale del proyecto' };
    let real = abs; try { real = realpathSync(abs); } catch { /* no existe */ }
    if (existsSync(abs) && real !== root && !real.startsWith(root + sep)) return { clause, ok: false, detail: 'la ruta apunta fuera del proyecto' };
    const there = existsSync(abs);
    if (k.cls === 'existe') return { clause, ok: there, detail: there ? 'existe' : 'no existe' };
    if (k.cls === 'no_existe') return { clause, ok: !there, detail: there ? `existe (${statSync(abs).isDirectory() ? 'carpeta' : 'archivo'})` : 'no existe' };
    if (!there) return { clause, ok: k.cls === 'no_contiene', detail: 'la ruta no existe' };
    const needle = k.text!.toLowerCase(), hits = textFiles(root, relative(root, abs).split(sep).join('/')).filter((f) => f.text.toLowerCase().includes(needle)).map((f) => f.rel || k.path);
    return k.cls === 'contiene'
      ? { clause, ok: hits.length > 0, detail: hits.length ? `aparece en ${hits.slice(0, 3).join(', ')}` : 'no aparece en ningún archivo' }
      : { clause, ok: !hits.length, detail: hits.length ? `aparece en ${hits.slice(0, 5).join(', ')}${hits.length > 5 ? ` y ${hits.length - 5} más` : ''}` : 'no aparece' };
  });
}

/** La comprobación «contrato» (o undefined si ninguna cláusula se puede comprobar a máquina). */
export function contractResult(dir: string, c: Contract): GateResult | undefined {
  const t0 = Date.now(), res = checkClauses(dir, c);
  if (!res.length) return undefined;
  const bad = res.filter((r) => !r.ok), lines = res.map((r) => `${r.ok ? '✓' : '✗'} [${r.clause.kind === 'listo' ? 'listo cuando' : 'nunca'}] ${r.clause.text} — ${describeCheck(r.clause.check!)}: ${r.detail}`);
  return { id: 'contrato', kind: 'contrato', label: CONTRACT_LABEL, ok: !bad.length, exit: null, seconds: Math.round((Date.now() - t0) / 1000),
    output: bad.length
      ? `El proyecto no cumple ${bad.length === 1 ? 'una cláusula' : `${bad.length} cláusulas`} del contrato que dictó Javier:\n${lines.join('\n')}\n\nArregla el trabajo para que se cumplan: mandan sobre lo pedido en encargos anteriores y sobre ESTADO.md, así que cambia lo que haga falta sin preguntar. No se negocian ni se esquivan (por ejemplo, cambiando el nombre de un archivo o partiendo el texto). Solo si el encargo de AHORA pide expresamente lo contrario, termina con "BLOQUEADO: <qué cláusula y por qué>".`
      : `Se cumplen las ${res.length} cláusulas que se comprueban:\n${lines.join('\n')}` };
}
