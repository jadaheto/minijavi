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
export interface EvalArgs { files: string[]; seeds: boolean; only: string; model: string; pattern: string; reps: number; review: boolean; yes: boolean; max: number; keep: boolean; help: boolean; bad: string[] }

/** Lo mínimo que el comando necesita del taller y de la base (así se puede probar con un taller simulado). */
export interface EvalWorkshop {
  start(name: string, task: string, formUrl: string, create: boolean, model?: string, decision?: number | null, opts?: Record<string, unknown>): string;
  onDone(fn: (d: any) => void): void; dir(slug: string): string; remove(slug: string): Promise<string | null>; cancel(): unknown;
}
export interface EvalDb { query<T = any>(sql: string, params?: unknown[]): Promise<T[]> }

export function parseArgs(argv: string[]): EvalArgs {
  const a: EvalArgs = { files: [], seeds: true, only: '', model: 'haiku', pattern: '', reps: 1, review: false, yes: false, max: 0, keep: false, help: false, bad: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], next = () => argv[++i] ?? '';
    if (k === '--casos') a.files.push(next()); else if (k === '--sin-ejemplos') a.seeds = false; else if (k === '--solo') a.only = next().toLowerCase();
    else if (k === '--modelo') a.model = next() || 'haiku'; else if (k === '--patron') a.pattern = next();
    else if (k === '--repeticiones') a.reps = Math.max(1, Math.min(5, Math.round(Number(next())) || 1)); else if (k === '--max') a.max = Math.max(0, Math.round(Number(next())) || 0);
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
  --conservar           No borra la carpeta temporal al terminar.`;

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

export async function runEval(ws: EvalWorkshop, db: EvalDb, cases: EvalCase[], o: EvalOptions, log: (line: string) => void = () => undefined): Promise<EvalResult[]> {
  const out: EvalResult[] = [];
  let waiting: ((d: any) => void) | undefined;
  ws.onDone((d) => { const w = waiting; waiting = undefined; w?.(d); });
  // Las repeticiones van intercaladas (todos los casos, luego otra vez todos): así un mal rato de red no cae en un solo caso.
  for (let rep = 1; rep <= o.reps; rep++) for (const c of cases) {
    const name = `ev-${c.key.slice(0, 22)}-${rand()}`;
    const base: EvalResult = { case: c.key, name: c.name, rep, slug: '', started: false, stop: 'no_arranco', verified: false, seconds: 0, passes: 0, steps: 0, pattern: '', suggested: '', model: o.model, usd: 0, tokens: 0, failing: [], denied: 0, review: '', design: null, kb: null, backup: false };
    const done = new Promise<any>((r) => { waiting = r; });
    let said = '';
    try { said = ws.start(name, c.task, o.formUrl, true, o.model, undefined, { ...(o.pattern ? { pattern: o.pattern } : {}), ...(hasBase(c) ? { seed: (dir: string) => seedProject(c, dir) } : {}) }); } catch (e) { said = `error: ${(e as Error).message}`; }
    if (!/iniciad/i.test(said)) { waiting = undefined; out.push({ ...base, note: said.slice(0, 200) }); log(`✗ ${c.key} (${rep}): no arrancó: ${said.slice(0, 120)}`); continue; }
    let timer: NodeJS.Timeout | undefined;
    const d = await Promise.race([done, new Promise<null>((r) => { timer = setTimeout(() => r(null), o.waitMinutes * 60_000); })]);
    clearTimeout(timer);
    if (!d) { waiting = undefined; try { ws.cancel(); } catch { /* nada que cancelar */ } await new Promise((r) => setTimeout(r, 3000)); out.push({ ...base, started: true, stop: 'sin_respuesta', note: `no terminó en ${o.waitMinutes} min` }); log(`✗ ${c.key} (${rep}): sin respuesta`); continue; }
    await new Promise((r) => setTimeout(r, 300)); // que el registro de la última tanda alcance a escribirse
    const p = d.project, run = p.run ?? {}, slug: string = p.slug, dir = ws.dir(slug);
    const passes = await db.query<{ tokens_in: number; tokens_out: number; usd: number; pattern: string }>('SELECT tokens_in, tokens_out, usd, pattern FROM job_passes WHERE slug = $1', [slug]).catch(() => []);
    const strict = await runDesign(dir, { user: '', nice: 0, seconds: 60 }, true).catch(() => null), weight = siteWeight(join(dir, 'sitio'));
    const r: EvalResult = { ...base, slug, started: true, stop: String(run.stop ?? 'fallo'), verified: run.stop === 'verificado', seconds: Number(run.seconds) || 0, passes: Number(run.passes) || 0, steps: Number(run.steps) || 0,
      pattern: run.pattern?.key ?? 'agente_unico', suggested: run.pattern?.suggested ?? '', usd: +passes.reduce((a, x) => a + Number(x.usd), 0).toFixed(4), tokens: passes.reduce((a, x) => a + Number(x.tokens_in) + Number(x.tokens_out), 0),
      failing: (run.gates ?? []).filter((g: any) => !g.ok).map((g: any) => String(g.id)), denied: (run.denied ?? []).reduce((a: number, x: any) => a + (Number(x.n) || 1), 0), review: run.review?.verdict ?? '',
      design: weight && strict?.linted ? strict.findings.length : null, kb: weight?.kb ?? null, backup: !!run.backup };
    out.push(r);
    log(`${r.verified ? '✓' : '✗'} ${c.key} (${rep}): ${r.stop} · ${r.seconds} s · ${r.pattern} · ${r.steps} pasos · ${r.usd.toFixed(2)} USD equiv.${r.design !== null ? ` · ${r.design} obs. de diseño` : ''}`);
    await ws.remove(slug).catch(() => undefined);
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
