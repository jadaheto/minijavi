import { join } from 'node:path';
import { runDesign } from '../workshop/design-check';
import { siteWeight } from '../workshop/goals';
import { EvalCase, hasBase, MIN_CASES, seedProject } from './cases';

/**
 * Corre casos de evaluación en un taller (etapa F). Cada caso es un encargo REAL: gasta la suscripción de Claude. Por eso
 * solo se usa desde el comando `npm run evaluar`, con un taller en una carpeta y una base temporales; nunca desde el
 * servidor del avatar ni por su cuenta.
 */
export interface EvalOptions { model: string; pattern?: string; reps: number; formUrl: string; waitMinutes: number }
export interface EvalResult {
  case: string; name: string; rep: number; slug: string; started: boolean; stop: string; verified: boolean; seconds: number; passes: number; steps: number;
  pattern: string; suggested: string; model: string; usd: number; tokens: number; failing: string[]; denied: number; review: string; design: number | null; kb: number | null; backup: boolean; note?: string;
}
export interface EvalArgs { files: string[]; seeds: boolean; only: string; model: string; pattern: string; reps: number; repsSet: boolean; review: boolean; yes: boolean; max: number; keep: boolean; help: boolean; bad: string[]; compare: boolean; a: string; b: string; board: boolean; variants: string[]; without: string[] }

/** Lo mínimo que el comando necesita del taller y de la base (así se puede probar con un taller simulado). */
export interface EvalWorkshop {
  start(name: string, task: string, formUrl: string, create: boolean, model?: string, decision?: number | null, opts?: Record<string, unknown>): string;
  onDone(fn: (d: any) => void): void; dir(slug: string): string; remove(slug: string): Promise<string | null>; cancel(): unknown;
}
export interface EvalDb { query<T = any>(sql: string, params?: unknown[]): Promise<T[]> }

export function parseArgs(argv: string[]): EvalArgs {
  const a: EvalArgs = { files: [], seeds: true, only: '', model: 'haiku', pattern: '', reps: 1, repsSet: false, review: false, yes: false, max: 0, keep: false, help: false, bad: [], compare: false, a: '', b: '', board: false, variants: [], without: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], next = () => argv[++i] ?? '';
    if (k === '--casos') a.files.push(next()); else if (k === '--sin-ejemplos') a.seeds = false; else if (k === '--solo') a.only = next().toLowerCase();
    else if (k === '--modelo') a.model = next() || 'haiku'; else if (k === '--patron') a.pattern = next();
    else if (k === '--repeticiones') { a.reps = Math.max(1, Math.min(5, Math.round(Number(next())) || 1)); a.repsSet = true; } else if (k === '--max') a.max = Math.max(0, Math.round(Number(next())) || 0);
    else if (k === '--comparar') a.compare = true; else if (k === '--a') a.a = next(); else if (k === '--b') a.b = next();
    else if (k === '--posiciones') a.board = true; else if (k === '--variante') a.variants.push(next()); else if (k === '--sin') a.without.push(...next().split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
    else if (k === '--revisor') a.review = true; else if (k === '--si') a.yes = true; else if (k === '--conservar') a.keep = true; else if (k === '--ayuda' || k === '-h' || k === '--help') a.help = true;
    else a.bad.push(k);
  }
  return a;
}

export const HELP = `npm run evaluar -- [opciones]
  Corre los casos de evaluación del taller. Cada caso es un encargo real de Claude Code (gasta la suscripción).
  --casos <archivo>     Suma los casos de un archivo descargado del panel (Taller → Casos de evaluación → Descargar).
  --sin-ejemplos        No incluye los casos de ejemplo del repositorio.
  --solo <texto>        Solo los casos cuyo nombre o clave contenga ese texto.
  --max <n>             Como mucho n casos.
  --modelo <nombre>     haiku (por defecto) | sonnet | opus | fable.
  --patron <nombre>     Fuerza la forma de trabajo (agente_unico, tuberia, orquestador, evaluador…). Sin esto decide el selector.
  --repeticiones <n>    Veces que se corre cada caso (1 a 5). Con una sola no se distingue el azar de una mejora.
  --revisor             Enciende el revisor independiente (gasta más).
  --si                  No pregunta antes de empezar.
  --conservar           No borra la carpeta temporal al terminar.

  Comparar dos configuraciones sobre los mismos casos (el doble de encargos):
  --comparar --a "<config>" --b "<config>"
      Cada config es una lista clave=valor separada por comas: modelo, patron, revisor=si y variables TALLER_ del
      funcionamiento. Ejemplos:
        --a "modelo=haiku" --b "modelo=sonnet"
        --a "patron=agente_unico" --b "patron=tuberia"
        --a "TALLER_CONTEXTO=completo" --b "TALLER_CONTEXTO=corto"
  --posiciones [--sin <pieza>] [--variante "<clave=valor>"]
                        Tabla de posiciones: la configuración base contra variantes que cambian UNA pieza cada una
                        (hasta 5). Cada caso se corre 3 veces por variante (cambia con --repeticiones). Gana quien deja
                        más casos verificados; con lo mismo, la más barata; luego la más rápida.
                        Piezas que se pueden apagar con --sin: callejones, ganchos, selector, diseno, correccion, tuberias, contexto.
        --posiciones --sin callejones --sin ganchos
        --posiciones --variante "TALLER_CONTEXTO=corto" --variante "modelo=sonnet"`;

export function pickCases(all: EvalCase[], a: Pick<EvalArgs, 'only' | 'max'>): EvalCase[] {
  let list = a.only ? all.filter((c) => c.key.includes(a.only) || c.name.toLowerCase().includes(a.only)) : all.slice();
  if (a.max > 0) list = list.slice(0, a.max);
  return list;
}

/** Aviso obligatorio con pocos casos: el resultado es una tendencia, no una medida. */
export function fewCasesNote(n: number): string {
  return n < MIN_CASES ? `Hay ${n} ${n === 1 ? 'caso' : 'casos'} (menos de ${MIN_CASES}): el resultado sirve como tendencia, no como medida. Marca más encargos como caso en el panel.` : '';
}

const rand = () => Math.random().toString(16).slice(2, 8).padEnd(6, '0');

/** Prepara un taller para correr casos de uno en uno (escucha su aviso de cierre una sola vez). */
export function makeRunner(ws: EvalWorkshop, db: EvalDb, o: EvalOptions, log: (line: string) => void = () => undefined, tag = '') {
  let waiting: ((d: any) => void) | undefined;
  ws.onDone((d) => { const w = waiting; waiting = undefined; w?.(d); });
  return async (c: EvalCase, rep: number): Promise<EvalResult> => {
    const name = `ev-${c.key.slice(0, 22)}-${rand()}`, pre = tag ? `[${tag}] ` : '';
    const base: EvalResult = { case: c.key, name: c.name, rep, slug: '', started: false, stop: 'no_arranco', verified: false, seconds: 0, passes: 0, steps: 0, pattern: '', suggested: '', model: o.model, usd: 0, tokens: 0, failing: [], denied: 0, review: '', design: null, kb: null, backup: false };
    const done = new Promise<any>((r) => { waiting = r; });
    let said = '';
    try { said = ws.start(name, c.task, o.formUrl, true, o.model, undefined, { ...(o.pattern ? { pattern: o.pattern } : {}), ...(hasBase(c) ? { seed: (dir: string) => seedProject(c, dir) } : {}) }); } catch (e) { said = `error: ${(e as Error).message}`; }
    if (!/iniciad/i.test(said)) { waiting = undefined; log(`${pre}✗ ${c.key} (${rep}): no arrancó: ${said.slice(0, 120)}`); return { ...base, note: said.slice(0, 200) }; }
    let timer: NodeJS.Timeout | undefined;
    const d = await Promise.race([done, new Promise<null>((r) => { timer = setTimeout(() => r(null), o.waitMinutes * 60_000); })]);
    clearTimeout(timer);
    if (!d) { waiting = undefined; try { ws.cancel(); } catch { /* nada que cancelar */ } await new Promise((r) => setTimeout(r, 3000)); log(`${pre}✗ ${c.key} (${rep}): sin respuesta`); return { ...base, started: true, stop: 'sin_respuesta', note: `no terminó en ${o.waitMinutes} min` }; }
    await new Promise((r) => setTimeout(r, 300)); // que el registro de la última tanda alcance a escribirse
    const p = d.project, run = p.run ?? {}, slug: string = p.slug, dir = ws.dir(slug);
    const passes = await db.query<{ tokens_in: number; tokens_out: number; usd: number; pattern: string }>('SELECT tokens_in, tokens_out, usd, pattern FROM job_passes WHERE slug = $1', [slug]).catch(() => []);
    const strict = await runDesign(dir, { user: '', nice: 0, seconds: 60 }, true).catch(() => null), weight = siteWeight(join(dir, 'sitio'));
    const r: EvalResult = { ...base, slug, started: true, stop: String(run.stop ?? 'fallo'), verified: run.stop === 'verificado', seconds: Number(run.seconds) || 0, passes: Number(run.passes) || 0, steps: Number(run.steps) || 0,
      pattern: run.pattern?.key ?? 'agente_unico', suggested: run.pattern?.suggested ?? '', usd: +passes.reduce((a, x) => a + Number(x.usd), 0).toFixed(4), tokens: passes.reduce((a, x) => a + Number(x.tokens_in) + Number(x.tokens_out), 0),
      failing: (run.gates ?? []).filter((g: any) => !g.ok).map((g: any) => String(g.id)), denied: (run.denied ?? []).reduce((a: number, x: any) => a + (Number(x.n) || 1), 0), review: run.review?.verdict ?? '',
      design: weight && strict?.linted ? strict.findings.length : null, kb: weight?.kb ?? null, backup: !!run.backup };
    log(`${pre}${r.verified ? '✓' : '✗'} ${c.key} (${rep}): ${r.stop} · ${r.seconds} s · ${r.pattern} · ${r.steps} pasos · ${r.usd.toFixed(2)} USD equiv.${r.design !== null ? ` · ${r.design} obs. de diseño` : ''}`);
    await ws.remove(slug).catch(() => undefined);
    return r;
  };
}

export async function runEval(ws: EvalWorkshop, db: EvalDb, cases: EvalCase[], o: EvalOptions, log: (line: string) => void = () => undefined): Promise<EvalResult[]> {
  const out: EvalResult[] = [], one = makeRunner(ws, db, o, log);
  // Las repeticiones van intercaladas (todos los casos, luego otra vez todos): así un mal rato de red no cae en un solo caso.
  for (let rep = 1; rep <= o.reps; rep++) for (const c of cases) out.push(await one(c, rep));
  return out;
}

// ---- Comparar dos configuraciones (F2): los mismos casos con A y con B, alternando quién va primero ----
export interface SideConfig { label: string; model: string; pattern: string; review: boolean; env: Record<string, string>; text: string }
/** Variables del taller que una configuración puede cambiar. Nada de claves, rutas, usuario ni límites de tiempo del comando. */
const SIDE_ENV = /^TALLER_(CALLEJONES_DIAS|CONTEXTO|SELECTOR|TUBERIAS|TUBERIAS_A_PEDIDO|PATRONES_A_PEDIDO|GANCHOS|DISENO|AUTO_FIX|MAX_PASSES|NO_PROGRESS|PASOS|MAX_WEB|MAX_SUBAGENTES|MAX_PARTES|MAX_RAMAS|RAMAS|RONDAS|SESSION_JOBS|REVIEW_MODEL|MODELO_PLAN|MODELO_PARTES|AUTO_MODELS)$/;
/** "modelo=sonnet,patron=tuberia,revisor=si,TALLER_CONTEXTO=corto" → la configuración de un lado. Devuelve un texto si algo no se entiende. */
export function parseSide(label: string, text: string, fallbackModel: string): SideConfig | string {
  const side: SideConfig = { label, model: fallbackModel, pattern: '', review: false, env: {}, text: text.trim() };
  for (const part of text.split(',').map((x) => x.trim()).filter(Boolean)) {
    const eq = part.indexOf('='); if (eq < 1) return `En la configuración ${label}, «${part}» no tiene la forma clave=valor.`;
    const k = part.slice(0, eq).trim(), v = part.slice(eq + 1).trim();
    if (k === 'modelo') { if (!/^[a-z0-9.-]{2,40}$/i.test(v)) return `Modelo no válido en ${label}: ${v}`; side.model = v; }
    else if (k === 'patron') { if (!/^[a-z_]{3,20}$/.test(v)) return `Patrón no válido en ${label}: ${v}`; side.pattern = v; }
    else if (k === 'revisor') side.review = /^(si|sí|1|true)$/i.test(v);
    else if (SIDE_ENV.test(k)) { if (v.length > 80 || /[\n\r]/.test(v)) return `Valor no válido para ${k} en ${label}.`; side.env[k] = v; }
    else return `En la configuración ${label} no se puede cambiar «${k}». Se puede: modelo, patron, revisor y variables TALLER_ del funcionamiento (contexto, selector, tuberías, pasos, rondas…).`;
  }
  return side;
}
export function sideText(s: SideConfig): string { return [`modelo ${s.model}`, s.pattern ? `forma ${s.pattern}` : 'forma según el selector', s.review ? 'con revisor' : '', ...Object.entries(s.env).map(([k, v]) => `${k}=${v}`)].filter(Boolean).join(' · '); }

/**
 * Piezas del arnés que se pueden APAGAR en la tabla de posiciones (H5), cada una con la variable que lo hace. La guardia de
 * pruebas y el contrato no se apagan: son seguridad y reglas de Javier, no algo que se mida para quitarlo.
 */
export const PIECES: Record<string, { env: string; value: string; text: string }> = {
  callejones: { env: 'TALLER_CALLEJONES_DIAS', value: '0', text: 'sin callejones sin salida' },
  ganchos: { env: 'TALLER_GANCHOS', value: '0', text: 'sin ganchos (también quita el límite de pasos)' },
  selector: { env: 'TALLER_SELECTOR', value: '0', text: 'sin selector de patrón (todo como agente único)' },
  diseno: { env: 'TALLER_DISENO', value: '0', text: 'sin revisión de diseño' },
  correccion: { env: 'TALLER_AUTO_FIX', value: '0', text: 'sin pasadas de corrección (una sola pasada)' },
  tuberias: { env: 'TALLER_TUBERIAS', value: '0', text: 'sin tuberías' },
  contexto: { env: 'TALLER_CONTEXTO', value: 'corto', text: 'instrucciones en modo corto' },
};
export const BOARD_MAX = 5;
/** Las variantes de la tabla de posiciones: base + una por --sin y por --variante. Cada variante cambia UNA cosa. Devuelve un texto si algo está mal. */
export function boardSides(a: Pick<EvalArgs, 'variants' | 'without' | 'model'>): SideConfig[] | string {
  const out: SideConfig[] = [{ label: 'base', model: a.model, pattern: '', review: false, env: {}, text: '' }];
  for (const name of a.without) {
    const p = PIECES[name]; if (!p) return `No conozco la pieza «${name}». Se pueden apagar: ${Object.keys(PIECES).join(', ')}.`;
    out.push({ label: `sin ${name}`, model: a.model, pattern: '', review: false, env: { [p.env]: p.value }, text: `${p.env}=${p.value}` });
  }
  for (const v of a.variants) {
    if (v.split(',').map((x) => x.trim()).filter(Boolean).length !== 1) return `La variante «${v}» debe cambiar UNA sola cosa (clave=valor). Para comparar combinaciones usa --comparar.`;
    const s = parseSide(v.trim(), v, a.model); if (typeof s === 'string') return s;
    out.push(s);
  }
  if (out.length < 2) return 'La tabla de posiciones necesita al menos una variante: --sin <pieza> o --variante "<clave=valor>".';
  if (out.length - 1 > BOARD_MAX) return `Como mucho ${BOARD_MAX} variantes además de la base (cada una multiplica los encargos).`;
  const seen = new Set<string>(); for (const s of out) { const k = sideText(s); if (seen.has(k)) return `Hay dos variantes iguales: ${s.label}.`; seen.add(k); }
  return out;
}
/** Corre cada caso con todas las configuraciones; quién va primero rota de caso en caso (un mal rato de red no cae siempre en la misma). */
export async function runMany(runs: RunOne[], cases: EvalCase[], reps: number): Promise<EvalResult[][]> {
  const out: EvalResult[][] = runs.map(() => []);
  let turn = 0;
  for (let rep = 1; rep <= reps; rep++) for (const c of cases) {
    const start = turn++ % runs.length;
    for (let k = 0; k < runs.length; k++) { const i = (start + k) % runs.length; out[i].push(await runs[i](c, rep)); }
  }
  return out;
}
export interface BoardRow { label: string; config: string; rank: number; s: EvalSummary; perCase: { case: string; ok: number; n: number }[] }
/** Posiciones: más verificados primero; con lo mismo, la más barata; luego la más rápida. */
export function boardSummary(cases: EvalCase[], sides: SideConfig[], results: EvalResult[][]): { rows: BoardRow[]; note: string } {
  const rows = sides.map((sd, i) => ({ label: sd.label, config: sideText(sd), rank: 0, s: summarize(results[i]), perCase: cases.map((c) => ({ case: c.key, ok: results[i].filter((r) => r.case === c.key && r.verified).length, n: results[i].filter((r) => r.case === c.key).length })).filter((x) => x.n) }));
  rows.sort((x, y) => y.s.rate - x.s.rate || x.s.usd - y.s.usd || x.s.seconds - y.s.seconds);
  rows.forEach((r, i) => { r.rank = i > 0 && r.s.rate === rows[i - 1].s.rate && r.s.usd === rows[i - 1].s.usd && r.s.seconds === rows[i - 1].s.seconds ? rows[i - 1].rank : i + 1; });
  const notes: string[] = [], reps = Math.max(0, ...rows.flatMap((r) => r.perCase.map((p) => p.n)));
  if (reps < 3) notes.push(`Con ${reps === 1 ? 'una sola repetición' : `${reps} repeticiones`} por caso, una diferencia pequeña puede ser azar.`);
  const few = fewCasesNote(new Set(rows[0]?.perCase.map((p) => p.case)).size); if (few) notes.push(few);
  return { rows, note: notes.join(' ') };
}
export function boardReport(cases: EvalCase[], sides: SideConfig[], results: EvalResult[][]): string {
  const b = boardSummary(cases, sides, results), pad = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t.padEnd(n));
  const base = b.rows.find((r) => r.label === 'base');
  const lines = [`${pad('#', 3)} ${pad('Variante', 30)} ${pad('Verificados', 16)} ${pad('USD eq.', 8)} ${pad('Tiempo', 8)} ${pad('Tokens', 9)} Diseño`];
  for (const r of b.rows) lines.push(`${pad(String(r.rank), 3)} ${pad(r.label, 30)} ${pad(`${r.s.verified} de ${r.s.started} (${Math.round(r.s.rate * 100)} %)`, 16)} ${pad(r.s.usd.toFixed(2), 8)} ${pad(`${r.s.seconds} s`, 8)} ${pad(`${Math.round(r.s.tokens / 1000)} mil`, 9)} ${r.s.design ?? '—'}`);
  lines.push('');
  for (const c of cases) { const cells = b.rows.map((r) => { const p = r.perCase.find((x) => x.case === c.key); return p ? `${r.label}: ${p.ok}/${p.n}` : ''; }).filter(Boolean); if (cells.length) lines.push(`${pad(c.name, 34)} ${cells.join(' · ')}`); }
  if (base) for (const r of b.rows) if (r !== base && r.s.rate < base.s.rate) lines.push(`«${r.label}» quedó por debajo de la base: esa pieza está ayudando.`);
  lines.push('', 'Gana quien deja más casos verificados; con lo mismo, la más barata y luego la más rápida.');
  if (b.note) lines.push(b.note);
  return lines.join('\n');
}

export interface CompareResult { A: EvalResult[]; B: EvalResult[] }
export type RunOne = (c: EvalCase, rep: number) => Promise<EvalResult>;
/** Cada caso se corre con las dos; quién va primero se alterna caso a caso y repetición a repetición. */
export async function runCompare(a: RunOne, b: RunOne, cases: EvalCase[], reps: number): Promise<CompareResult> {
  const out: CompareResult = { A: [], B: [] };
  let turn = 0;
  for (let rep = 1; rep <= reps; rep++) for (const c of cases) {
    const first = turn++ % 2 === 0 ? 'A' : 'B';
    for (const side of first === 'A' ? (['A', 'B'] as const) : (['B', 'A'] as const)) out[side].push(await (side === 'A' ? a : b)(c, rep));
  }
  return out;
}

const median = (v: number[]) => { if (!v.length) return 0; const s = v.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export interface EvalSummary { runs: number; cases: number; started: number; verified: number; rate: number; seconds: number; usd: number; tokens: number; design: number | null; denied: number; stops: Record<string, number>; note: string }
export function summarize(results: EvalResult[]): EvalSummary {
  const ran = results.filter((r) => r.started), ok = ran.filter((r) => r.verified), des = ran.filter((r) => r.design !== null).map((r) => r.design as number), stops: Record<string, number> = {};
  for (const r of results) stops[r.stop] = (stops[r.stop] ?? 0) + 1;
  const cases = new Set(results.map((r) => r.case)).size;
  return { runs: results.length, cases, started: ran.length, verified: ok.length, rate: ran.length ? ok.length / ran.length : 0, seconds: Math.round(median(ran.map((r) => r.seconds))), usd: +ran.reduce((a, r) => a + r.usd, 0).toFixed(2),
    tokens: ran.reduce((a, r) => a + r.tokens, 0), design: des.length ? +(des.reduce((a, b) => a + b, 0) / des.length).toFixed(1) : null, denied: ran.reduce((a, r) => a + r.denied, 0), stops, note: fewCasesNote(cases) };
}

/** La tabla que imprime el comando: una fila por caso (con sus repeticiones) y el total. */
export function report(cases: EvalCase[], results: EvalResult[]): string {
  const pad = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s.padEnd(n)), lines = [`${pad('Caso', 34)} ${pad('Verificado', 11)} ${pad('Tiempo', 8)} ${pad('USD eq.', 8)} ${pad('Forma', 14)} ${pad('Diseño', 7)} Antes`];
  for (const c of cases) {
    const rs = results.filter((r) => r.case === c.key); if (!rs.length) continue;
    const ok = rs.filter((r) => r.verified).length, des = rs.filter((r) => r.design !== null).map((r) => r.design);
    const before = c.baseline ? `${c.baseline.verified ? 'verificado' : c.baseline.stop} en ${c.baseline.seconds} s (${c.baseline.model})` : '—';
    lines.push(`${pad(c.name, 34)} ${pad(`${ok} de ${rs.length}`, 11)} ${pad(`${Math.round(median(rs.filter((r) => r.started).map((r) => r.seconds)))} s`, 8)} ${pad(rs.reduce((a, r) => a + r.usd, 0).toFixed(2), 8)} ${pad([...new Set(rs.map((r) => r.pattern).filter(Boolean))].join(',') || '—', 14)} ${pad(des.length ? des.join('/') : '—', 7)} ${before}`);
    for (const r of rs.filter((x) => !x.verified)) lines.push(`   └ corrida ${r.rep}: ${r.stop}${r.failing.length ? ` (falla: ${r.failing.join(', ')})` : ''}${r.note ? ` · ${r.note}` : ''}`);
  }
  const s = summarize(results);
  lines.push('', `Total: ${s.verified} de ${s.started} verificados (${Math.round(s.rate * 100)} %) · tiempo típico ${s.seconds} s · ${s.usd.toFixed(2)} USD equivalentes · ${Math.round(s.tokens / 1000)} mil tokens${s.design !== null ? ` · ${s.design} observaciones de diseño en promedio` : ''}${s.denied ? ` · ${s.denied} acciones negadas` : ''}.`);
  if (s.runs > s.started) lines.push(`${s.runs - s.started} no arrancaron.`);
  if (s.note) lines.push(s.note);
  return lines.join('\n');
}

export interface CompareSummary { cases: number; reps: number; winsA: number; winsB: number; ties: number; A: EvalSummary; B: EvalSummary; perCase: { case: string; name: string; a: number; b: number; n: number; winner: 'A' | 'B' | 'empate' }[]; note: string }
/**
 * Quién quedó mejor. Un caso lo "gana" quien lo dejó verificado más veces; con lo mismo, es empate (tiempo y costo se
 * muestran, pero no deciden: varían mucho de una corrida a otra).
 */
export function compareSummary(cases: EvalCase[], r: CompareResult): CompareSummary {
  const perCase = cases.map((c) => { const a = r.A.filter((x) => x.case === c.key), b = r.B.filter((x) => x.case === c.key), va = a.filter((x) => x.verified).length, vb = b.filter((x) => x.verified).length; return { case: c.key, name: c.name, a: va, b: vb, n: Math.max(a.length, b.length), winner: (va > vb ? 'A' : vb > va ? 'B' : 'empate') as 'A' | 'B' | 'empate' }; }).filter((x) => x.n > 0);
  const reps = Math.max(0, ...perCase.map((x) => x.n)), notes: string[] = [];
  if (reps < 2) notes.push('Con una sola repetición, una diferencia de un caso puede ser azar: repite con --repeticiones 2 o más antes de decidir.');
  const few = fewCasesNote(perCase.length); if (few) notes.push(few);
  return { cases: perCase.length, reps, winsA: perCase.filter((x) => x.winner === 'A').length, winsB: perCase.filter((x) => x.winner === 'B').length, ties: perCase.filter((x) => x.winner === 'empate').length, A: summarize(r.A), B: summarize(r.B), perCase, note: notes.join(' ') };
}

export function compareReport(cases: EvalCase[], r: CompareResult, a: SideConfig, b: SideConfig): string {
  const s = compareSummary(cases, r), pad = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t.padEnd(n));
  const med = (list: EvalResult[]) => `${Math.round(median(list.filter((x) => x.started).map((x) => x.seconds)))} s`, usd = (list: EvalResult[]) => list.reduce((t, x) => t + x.usd, 0).toFixed(2);
  const lines = [`A: ${sideText(a)}`, `B: ${sideText(b)}`, '', `${pad('Caso', 34)} ${pad('Verif. A', 9)} ${pad('Verif. B', 9)} ${pad('Tiempo A/B', 14)} ${pad('USD A/B', 12)} Mejor`];
  for (const pc of s.perCase) { const la = r.A.filter((x) => x.case === pc.case), lb = r.B.filter((x) => x.case === pc.case); lines.push(`${pad(pc.name, 34)} ${pad(`${pc.a} de ${la.length}`, 9)} ${pad(`${pc.b} de ${lb.length}`, 9)} ${pad(`${med(la)} / ${med(lb)}`, 14)} ${pad(`${usd(la)} / ${usd(lb)}`, 12)} ${pc.winner}`); }
  const line = (k: string, x: EvalSummary) => `${k}: ${x.verified} de ${x.started} verificados (${Math.round(x.rate * 100)} %) · tiempo típico ${x.seconds} s · ${x.usd.toFixed(2)} USD equiv. · ${Math.round(x.tokens / 1000)} mil tokens${x.design !== null ? ` · ${x.design} obs. de diseño` : ''}${x.denied ? ` · ${x.denied} negadas` : ''}`;
  lines.push('', line('A', s.A), line('B', s.B), '', `Por casos: A mejor en ${s.winsA}, B mejor en ${s.winsB}, empate en ${s.ties}. (Gana quien deja el caso verificado más veces; tiempo y costo no deciden.)`);
  if (s.note) lines.push(s.note);
  return lines.join('\n');
}

