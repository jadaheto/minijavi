import type { CompareResult, EvalResult, SideConfig } from './runner';
import { boardSummary, compareSummary, sideText, summarize } from './runner';
import type { EvalCase } from './cases';

/**
 * Historial de evaluaciones (F3). El comando corre en el computador de Javier y deja en su archivo un bloque `panel` con
 * el resumen; el panel lo sube y el servidor lo guarda después de limpiarlo. Es un archivo que llega de fuera: nada de él
 * se ejecuta ni se muestra sin pasar por `cleanRun`.
 */
export interface RunSide { config: string; runs: number; started: number; verified: number; rate: number; seconds: number; usd: number; tokens: number; design: number | null }
export interface RunCase { case: string; name: string; n: number; ok: number[] }
export interface PanelRun { kind: 'corrida' | 'comparacion' | 'posiciones'; at: string; minutes: number; version: string; reps: number; sides: RunSide[]; wins?: { a: number; b: number; ties: number }; cases: RunCase[] }

const side = (config: string, results: EvalResult[]): RunSide => { const s = summarize(results); return { config, runs: s.runs, started: s.started, verified: s.verified, rate: +s.rate.toFixed(4), seconds: s.seconds, usd: s.usd, tokens: s.tokens, design: s.design }; };
const count = (results: EvalResult[], key: string) => results.filter((r) => r.case === key && r.verified).length;

export function panelRun(cases: EvalCase[], results: EvalResult[], config: string, meta: { at: string; minutes: number; version: string; reps: number }): PanelRun {
  return { kind: 'corrida', ...meta, sides: [side(config, results)], cases: cases.filter((c) => results.some((r) => r.case === c.key)).map((c) => ({ case: c.key, name: c.name, n: results.filter((r) => r.case === c.key).length, ok: [count(results, c.key)] })) };
}
export function panelCompare(cases: EvalCase[], r: CompareResult, a: SideConfig, b: SideConfig, meta: { at: string; minutes: number; version: string; reps: number }): PanelRun {
  const s = compareSummary(cases, r);
  return { kind: 'comparacion', ...meta, sides: [side(sideText(a), r.A), side(sideText(b), r.B)], wins: { a: s.winsA, b: s.winsB, ties: s.ties }, cases: s.perCase.map((p) => ({ case: p.case, name: p.name, n: p.n, ok: [p.a, p.b] })) };
}

/** Tabla de posiciones (H5): un lado por variante, ya ordenados (la base va con su etiqueta). */
export function panelBoard(cases: EvalCase[], sides: SideConfig[], results: EvalResult[][], meta: { at: string; minutes: number; version: string; reps: number }): PanelRun {
  const b = boardSummary(cases, sides, results), idx = b.rows.map((r) => sides.findIndex((s) => s.label === r.label));
  return { kind: 'posiciones', ...meta, sides: idx.map((i) => side(`${sides[i].label}${sides[i].text ? ` · ${sideText(sides[i])}` : ''}`, results[i])),
    cases: cases.filter((c) => results.some((rs) => rs.some((r) => r.case === c.key))).map((c) => ({ case: c.key, name: c.name, n: Math.max(...idx.map((i) => results[i].filter((r) => r.case === c.key).length)), ok: idx.map((i) => count(results[i], c.key)) })) };
}

const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const num = (v: unknown, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min; };
const int = (v: unknown, min: number, max: number) => Math.round(num(v, min, max));

/** Deja solo lo que tiene la forma esperada. `null` = eso no es el resumen de una evaluación. */
export function cleanRun(raw: unknown): PanelRun | null {
  const j = raw as any;
  if (!j || typeof j !== 'object' || (j.kind !== 'corrida' && j.kind !== 'comparacion' && j.kind !== 'posiciones') || !Array.isArray(j.sides) || !Array.isArray(j.cases)) return null;
  const want = j.kind === 'comparacion' ? 2 : j.kind === 'posiciones' ? Math.min(6, Math.max(2, j.sides.length)) : 1, at = Date.parse(String(j.at));
  if (j.sides.length !== want || !Number.isFinite(at) || at > Date.now() + 86_400_000 || j.cases.length < 1 || j.cases.length > 300) return null;
  const sides: RunSide[] = j.sides.map((s: any) => { const started = int(s?.started, 0, 5000), verified = Math.min(started, int(s?.verified, 0, 5000)); return { config: text(s?.config, 240), runs: Math.max(started, int(s?.runs, 0, 5000)), started, verified, rate: started ? +(verified / started).toFixed(4) : 0, seconds: int(s?.seconds, 0, 100_000), usd: +num(s?.usd, 0, 100_000).toFixed(2), tokens: int(s?.tokens, 0, 1e10), design: s?.design === null || s?.design === undefined ? null : +num(s.design, 0, 1000).toFixed(1) }; });
  if (sides.some((s) => !s.config)) return null;
  const cases: RunCase[] = [];
  for (const c of j.cases) { const key = text(c?.case, 40), name = text(c?.name, 80), n = int(c?.n, 0, 50); if (!/^[a-z0-9-]{1,40}$/.test(key) || !name || !Array.isArray(c?.ok) || c.ok.length !== want) return null; cases.push({ case: key, name, n, ok: c.ok.map((v: unknown) => Math.min(n, int(v, 0, 50))) }); }
  const out: PanelRun = { kind: j.kind, at: new Date(at).toISOString(), minutes: +num(j.minutes, 0, 100_000).toFixed(1), version: /^[0-9a-f]{4,40}$/.test(String(j.version ?? '')) ? String(j.version).slice(0, 12) : '', reps: int(j.reps, 1, 5), sides, cases };
  if (j.kind === 'posiciones') { // el orden se recalcula: no se confía en el del archivo
    const order = sides.map((_, i) => i).sort((x, y) => sides[y].rate - sides[x].rate || sides[x].usd - sides[y].usd || sides[x].seconds - sides[y].seconds);
    out.sides = order.map((i) => sides[i]); out.cases = cases.map((c) => ({ ...c, ok: order.map((i) => c.ok[i]) }));
  } else if (want === 2) { const a = cases.filter((c) => c.ok[0] > c.ok[1]).length, b = cases.filter((c) => c.ok[1] > c.ok[0]).length; out.wins = { a, b, ties: cases.length - a - b }; } // se recalcula: no se confía en el del archivo
  return out;
}

export interface RunDelta { previousAt: string; rate: number; worse: string[]; better: string[] }
/**
 * Qué cambió respecto a la corrida anterior comparable (mismo tipo y misma configuración). `list` va de la más nueva a la
 * más vieja. Solo para corridas sencillas: una comparación ya trae sus dos lados.
 */
export function deltas(list: PanelRun[]): (RunDelta | null)[] {
  return list.map((r, i) => {
    if (r.kind !== 'corrida') return null;
    const prev = list.slice(i + 1).find((p) => p.kind === 'corrida' && p.sides[0].config === r.sides[0].config);
    if (!prev) return null;
    const share = (c: RunCase) => (c.n ? c.ok[0] / c.n : 0), worse: string[] = [], better: string[] = [];
    for (const c of r.cases) { const before = prev.cases.find((p) => p.case === c.case); if (!before) continue; if (share(c) < share(before)) worse.push(c.name); else if (share(c) > share(before)) better.push(c.name); }
    return { previousAt: prev.at, rate: +(r.sides[0].rate - prev.sides[0].rate).toFixed(4), worse: worse.slice(0, 20), better: better.slice(0, 20) };
  });
}
