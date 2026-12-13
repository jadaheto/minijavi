import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

/**
 * Casos de evaluación del taller (etapa F, 2026-12-13). Un caso es un encargo que se puede repetir: su texto, el estado
 * del proyecto ANTES del encargo y, si salió de un encargo real, cómo le fue esa vez. No guarda "la respuesta correcta":
 * cada corrida la juzgan las comprobaciones del servidor.
 *  - Los de ejemplo viven en `content/evaluacion/casos.json` (base como archivos de texto).
 *  - Los que Javier marca en el panel se descargan como un archivo con la misma forma (base como .tar.gz en base64).
 */
export interface CaseBaseline { stop: string; verified: boolean; pattern: string; model: string; seconds: number; passes: number; steps: number; usd: number; at: string }
export interface EvalCase { key: string; name: string; task: string; source: 'ejemplo' | 'panel'; base?: { files?: Record<string, string>; tgz?: string }; baseline?: CaseBaseline }

export const SEED_FILE = resolve(__dirname, '..', '..', 'content', 'evaluacion', 'casos.json');
export const MIN_CASES = 20;
const MAX_CASES = 200, MAX_FILES = 300, MAX_TEXT = 2_000_000, MAX_TGZ_B64 = 8_000_000;

const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, max);
/** Una ruta relativa sencilla, sin salir de la carpeta ni tocar lo que el taller reserva. */
export function safeRel(p: string): boolean {
  return typeof p === 'string' && p.length > 0 && p.length < 200 && !p.startsWith('/') && !p.includes('\\') && !p.includes('\0') && p.split('/').every((s) => s !== '' && s !== '.' && s !== '..') && !/^(\.git|\.claude|node_modules)(\/|$)/.test(p);
}

/** Lee casos de un texto JSON (`{cases: [...]}` o una lista). Lo que no tenga la forma esperada se descarta. */
export function parseCases(text: string, source: EvalCase['source']): EvalCase[] {
  let j: any; try { j = JSON.parse(text); } catch { return []; }
  const list: any[] = Array.isArray(j) ? j : Array.isArray(j?.cases) ? j.cases : [];
  const out: EvalCase[] = [], seen = new Set<string>();
  for (const c of list.slice(0, MAX_CASES)) {
    const name = clean(c?.name, 80), task = clean(c?.task, 2000);
    if (!name || task.length < 8) continue;
    let key = (clean(c?.key, 40) || name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'caso';
    while (seen.has(key)) key = `${key.slice(0, 36)}-${seen.size}`;
    seen.add(key);
    const ec: EvalCase = { key, name, task, source };
    if (c?.base && typeof c.base === 'object') {
      if (typeof c.base.tgz === 'string' && c.base.tgz.length <= MAX_TGZ_B64 && /^[A-Za-z0-9+/=\s]+$/.test(c.base.tgz)) ec.base = { tgz: c.base.tgz.replace(/\s+/g, '') };
      else if (c.base.files && typeof c.base.files === 'object') {
        const files: Record<string, string> = {}; let total = 0;
        for (const [p, v] of Object.entries(c.base.files).slice(0, MAX_FILES)) { if (!safeRel(p) || typeof v !== 'string') continue; total += v.length; if (total > MAX_TEXT) break; files[p] = v; }
        if (Object.keys(files).length) ec.base = { files };
      }
    }
    const b = c?.baseline;
    if (b && typeof b === 'object' && typeof b.stop === 'string') ec.baseline = { stop: clean(b.stop, 30), verified: !!b.verified, pattern: clean(b.pattern, 30), model: clean(b.model, 40), seconds: Number(b.seconds) || 0, passes: Number(b.passes) || 0, steps: Number(b.steps) || 0, usd: Number(b.usd) || 0, at: clean(b.at, 40) };
    out.push(ec);
  }
  return out;
}

export function seedCases(file = SEED_FILE): EvalCase[] { try { return parseCases(readFileSync(file, 'utf8'), 'ejemplo'); } catch { return []; } }

/** Quita de una carpeta recién extraída todo lo que no sea archivo o carpeta normal (enlaces, dispositivos) y lo reservado. */
function scrub(dir: string, root = dir, depth = 0): void {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n); let st; try { st = lstatSync(p); } catch { continue; }
    const rel = p.slice(root.length + 1).split(sep).join('/');
    if (st.isSymbolicLink() || (!st.isFile() && !st.isDirectory()) || !safeRel(rel) || depth > 12) { rmSync(p, { recursive: true, force: true }); continue; }
    if (st.isDirectory()) scrub(p, root, depth + 1);
  }
}

/** Deja en `dir` (vacía) el estado del proyecto antes del encargo. Sin base no hace nada: el proyecto empieza vacío. */
export function seedProject(c: EvalCase, dir: string): void {
  if (!c.base) return;
  if (c.base.files) {
    for (const [p, v] of Object.entries(c.base.files)) { if (!safeRel(p)) continue; const f = join(dir, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, v); }
    return;
  }
  if (c.base.tgz) {
    const tmp = join(dir, '.base.tgz'); writeFileSync(tmp, Buffer.from(c.base.tgz, 'base64'));
    // tar sin shell; no restaura dueños ni permisos especiales. Después se quita todo lo que no sea archivo o carpeta normal.
    const r = spawnSync('tar', ['-xzf', tmp, '-C', dir, '--no-same-owner', '--no-same-permissions'], { stdio: 'ignore', timeout: 60_000 });
    rmSync(tmp, { force: true });
    if (r.status !== 0) throw new Error('no se pudo extraer el estado inicial del caso');
    scrub(dir);
  }
}

export function hasBase(c: EvalCase): boolean { return !!(c.base?.tgz || (c.base?.files && Object.keys(c.base.files).length)); }
