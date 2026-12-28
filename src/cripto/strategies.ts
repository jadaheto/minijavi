/**
 * Estrategias versionadas (2026-12-28). Cada estrategia vive en strategies/<nombre>.json con sus versiones. Cambiar un
 * número = versión nueva, que arranca en papel JUNTO a la anterior: una versión ya vista nunca cambia sus números (el
 * servidor guarda su huella y, si el archivo la contradice, esa versión deja de abrir posiciones y avisa).
 * Ninguna se juzga antes de 30 operaciones cerradas en papel. Código puro salvo `loadStrategies`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ExitRules { stopPct: number; takePct: number; hours: number }
export interface StrategyVersion { version: number; active: boolean; exit: ExitRules; note: string; hash: string }
export interface Strategy { name: string; description: string; versions: StrategyVersion[] }
export const MIN_TRADES = 30;

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
const clean = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
/** La huella de una versión: solo sus números. La nota y si está activa no cuentan. */
export const exitHash = (e: ExitRules) => createHash('sha256').update(`stop=${e.stopPct};take=${e.takePct};horas=${e.hours}`).digest('hex').slice(0, 12);

export function parseStrategy(text: string): { ok: true; strategy: Strategy } | { ok: false; error: string } {
  let raw: any; try { raw = JSON.parse(text); } catch { return { ok: false, error: 'no es JSON válido' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'debe ser un objeto' };
  const name = String(raw.nombre ?? ''); if (!/^[a-z0-9_-]{1,40}$/.test(name)) return { ok: false, error: 'falta «nombre» (minúsculas, números, guion)' };
  if (!Array.isArray(raw.versiones) || !raw.versiones.length || raw.versiones.length > 50) return { ok: false, error: 'falta «versiones»' };
  const versions: StrategyVersion[] = [], seen = new Set<number>();
  for (const v of raw.versiones) {
    const version = Number(v?.version); if (!Number.isInteger(version) || version < 1 || version > 9999 || seen.has(version)) return { ok: false, error: 'cada versión lleva un número entero distinto' };
    seen.add(version);
    const stopPct = num(v?.salida?.stop_pct, 1, 99), takePct = num(v?.salida?.take_pct, 1, 1000), hours = num(v?.salida?.horas, 1, 720);
    if (stopPct === undefined || takePct === undefined || hours === undefined) return { ok: false, error: `a la versión ${version} le falta un número de salida (stop_pct, take_pct, horas)` };
    const exit = { stopPct, takePct, hours };
    versions.push({ version, active: v?.activa !== false, exit, note: clean(v?.nota, 200), hash: exitHash(exit) });
  }
  return { ok: true, strategy: { name, description: clean(raw.descripcion, 300), versions: versions.sort((a, b) => a.version - b.version) } };
}

/** Lee strategies/*.json. Un archivo malo no tumba los demás: sale en `errors`. */
export function loadStrategies(dir: string): { strategies: Strategy[]; errors: string[] } {
  const strategies: Strategy[] = [], errors: string[] = [];
  if (!existsSync(dir)) return { strategies, errors: [`no existe la carpeta ${dir}`] };
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    try { const r = parseStrategy(readFileSync(join(dir, f), 'utf8')); if (!r.ok) { errors.push(`${f}: ${r.error}`); continue; } if (`${r.strategy.name}.json` !== f) { errors.push(`${f}: el nombre de adentro («${r.strategy.name}») no coincide con el archivo`); continue; } strategies.push(r.strategy); }
    catch (e) { errors.push(`${f}: ${(e as Error).message}`); }
  }
  return { strategies, errors };
}

export interface Verdict { closed: number; need: number; avg: number | null; avgNoBest: number | null; net: number; verdict: 'pronto' | 'pasa' | 'no_pasa'; text: string }
/**
 * El juicio: con menos de 30 cerradas, «muy pronto para juzgar». Con 30 o más pasa si el promedio DESPUÉS DE COSTOS es
 * mayor que cero, y sigue siéndolo al quitar la mejor operación (para que una sola no explique el resultado).
 */
export function judge(pnls: number[], need = MIN_TRADES): Verdict {
  const p = pnls.filter((x) => Number.isFinite(x)), closed = p.length, r2 = (n: number) => Math.round(n * 100) / 100;
  const net = r2(p.reduce((s, x) => s + x, 0)), avg = closed ? r2(net / closed) : null;
  const rest = closed > 1 ? [...p].sort((a, b) => b - a).slice(1) : [], avgNoBest = rest.length ? r2(rest.reduce((s, x) => s + x, 0) / rest.length) : null;
  if (closed < need) return { closed, need, avg, avgNoBest, net, verdict: 'pronto', text: `muy pronto para juzgar (${closed} de ${need} cerradas)` };
  const ok = avg !== null && avg > 0 && avgNoBest !== null && avgNoBest > 0;
  return { closed, need, avg, avgNoBest, net, verdict: ok ? 'pasa' : 'no_pasa', text: ok ? `pasa: promedio ${avg} USD por operación después de costos, y ${avgNoBest} sin la mejor` : `no pasa: promedio ${avg} USD por operación después de costos${avg !== null && avg > 0 ? `, pero ${avgNoBest} sin la mejor` : ''}` };
}
