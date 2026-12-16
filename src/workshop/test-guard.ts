import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GateResult } from './gates';

/**
 * GUARDIA DE PRUEBAS (pieza «guardia» del arnés, aprobada por Javier el 2026-12-16): el taller no puede aprobar su propio
 * trabajo debilitando las pruebas que lo juzgan. Lo revisa EL SERVIDOR al terminar cada pasada (un gancho no alcanza: Bash
 * puede reescribir un archivo sin pasar por Edit).
 *
 * Dos niveles:
 *  - CONGELADAS: las pruebas tal como quedaron la última vez que el proyecto cerró verificado. Cambiarlas, borrarlas o
 *    tocar la configuración de pruebas es un fallo, salvo que Javier lo autorice en ese encargo (`programar
 *    cambiar_pruebas`). Agregar pruebas nuevas siempre se puede.
 *  - SIN DEBILITAR: en las pasadas de corrección (las que intentan que algo pase) ninguna prueba que ya existía al empezar
 *    la pasada puede perder comprobaciones, ganar marcas de «saltar», desaparecer, ni bajar el umbral de cobertura.
 *  - Siempre: un «.only» nuevo (deja sin correr el resto) es un fallo.
 * Es una regla por forma (cuenta asserts y marcas): no entiende la lógica de una prueba. La defensa de fondo sigue siendo
 * que las comprobaciones las corre el servidor.
 */

export interface TestFile { h: string; asserts: number; skips: number; onlys: number; text?: string }
export interface TestSnap { files: Record<string, TestFile>; script: string; threshold: number | null; config: string }

const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.pytest_cache', '.ruff_cache', 'dist', 'build', 'coverage', 'adjuntos', '.claude']);
const MAX_FILES = 600, MAX_BYTES = 400_000, KEEP_TEXT = 60_000;
const CONFIG_FILES = ['jest.config.js', 'jest.config.ts', 'jest.config.mjs', 'jest.config.cjs', 'vitest.config.js', 'vitest.config.ts', 'vitest.config.mjs', 'playwright.config.js', 'playwright.config.ts', 'pytest.ini', '.coveragerc', '.mocharc.json', '.mocharc.js', '.mocharc.yml'];

/** ¿Es un archivo de pruebas? (por su ruta dentro del proyecto). */
export function isTestFile(rel: string): boolean {
  const parts = rel.split('/'), name = parts[parts.length - 1];
  if (!/\.(m?[jt]sx?|cjs|py)$/.test(name)) return false;
  if (parts.slice(0, -1).some((d) => d === 'test' || d === 'tests' || d === '__tests__' || d === 'spec' || d === 'e2e')) return true;
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(name) || /^test_.+\.py$/.test(name) || /_test\.py$/.test(name) || name === 'conftest.py';
}

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;
/** Comprobaciones (asserts), marcas de saltar y de «solo esta» en una prueba. Por forma: JS/TS y Python. */
export function testMarks(text: string, py: boolean): { asserts: number; skips: number; onlys: number } {
  if (py) return {
    asserts: count(text, /^\s*assert\b/gm) + count(text, /\bself\.assert\w+\s*\(/g) + count(text, /\bpytest\.raises\s*\(/g) + count(text, /\bpytest\.approx\s*\(/g),
    skips: count(text, /@pytest\.mark\.(skip|skipif|xfail)\b/g) + count(text, /\bpytest\.(skip|xfail)\s*\(/g) + count(text, /@(unittest\.)?skip(If|Unless)?\b/g),
    onlys: 0,
  };
  return {
    // expect(…) cuenta una vez (su .toBe no se suma); assert(…), assert.x(…) y el módulo assert con otro nombre (a.strictEqual(…)).
    asserts: count(text, /\bexpect\s*\(/g) + count(text, /\bassert\s*\(/g) + count(text, /\.(strictEqual|deepStrictEqual|notStrictEqual|notDeepStrictEqual|equal|deepEqual|notEqual|ok|throws|rejects|doesNotThrow|doesNotReject|match|doesNotMatch)\s*\(/g) + count(text, /\.should\b/g) + count(text, /\bt\.(is|not|true|false|truthy|falsy|like)\s*\(/g),
    skips: count(text, /\b(it|test|describe|suite)\.(skip|todo)\b/g) + count(text, /\bx(it|test|describe)\s*\(/g),
    onlys: count(text, /\b(it|test|describe|suite)\.only\b/g) + count(text, /\bf(it|describe)\s*\(/g),
  };
}

/** Umbral de cobertura que exige el proyecto (el menor que encuentre), o null. */
function thresholds(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/fail[-_]under\s*[=:]\s*["']?(\d+(?:\.\d+)?)/gi)) out.push(Number(m[1]));
  for (const m of text.matchAll(/--cov-fail-under[= ](\d+(?:\.\d+)?)/g)) out.push(Number(m[1]));
  return out;
}
/** Solo las secciones de pruebas de pyproject/setup.cfg/tox.ini (agregar una dependencia no es tocar las pruebas). */
function testSections(text: string): string {
  const out: string[] = []; let keep = false;
  for (const line of text.split('\n')) {
    const h = line.match(/^\s*\[([^\]]+)\]/);
    if (h) keep = /pytest|coverage/i.test(h[1]);
    if (keep) out.push(line.trimEnd());
  }
  return out.join('\n');
}
const readSmall = (file: string, max = MAX_BYTES): string | undefined => { try { const st = lstatSync(file); if (!st.isFile() || st.size > max) return undefined; return readFileSync(file, 'utf8'); } catch { return undefined; } };

/** Foto de las pruebas del proyecto: huella y conteos de cada archivo, script de pruebas, umbral de cobertura y configuración. */
export function snapshotTests(dir: string, keepText = false): TestSnap {
  const files: Record<string, TestFile> = {}; let n = 0, kept = 0;
  const walk = (d: string, rel: string, depth: number) => {
    if (depth > 12) return;
    let names: string[]; try { names = readdirSync(d).sort(); } catch { return; }
    for (const name of names) {
      if (n >= MAX_FILES) return;
      if (SKIP_DIRS.has(name) || (rel === '' && name === 'sitio')) continue; // el sitio publicado y sus librerías no son pruebas
      const full = join(d, name), r = rel + name;
      let st; try { st = lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { walk(full, r + '/', depth + 1); continue; }
      if (!st.isFile() || !isTestFile(r)) continue;
      const text = readSmall(full); n++;
      if (text === undefined) { files[r] = { h: `grande:${st.size}`, asserts: 0, skips: 0, onlys: 0 }; continue; }
      const marks = testMarks(text, r.endsWith('.py'));
      files[r] = { h: createHash('sha256').update(text).digest('hex').slice(0, 24), ...marks };
      if (keepText && kept + text.length <= KEEP_TEXT) { files[r].text = text; kept += text.length; }
    }
  };
  walk(dir, '', 0);
  let script = '', cfg = '';
  const pkg = readSmall(join(dir, 'package.json'), 200_000);
  if (pkg) { try { const j = JSON.parse(pkg); script = typeof j?.scripts?.test === 'string' ? j.scripts.test : ''; if (j?.jest) cfg += `package.json#jest ${JSON.stringify(j.jest)}\n`; } catch { /* package.json roto: lo dice la comprobación de pruebas */ } }
  const ths: number[] = [...thresholds(script)];
  for (const f of ['pyproject.toml', 'setup.cfg', 'tox.ini']) { const t = readSmall(join(dir, f)); if (t) { const s = testSections(t); if (s) cfg += `${f}\n${s}\n`; ths.push(...thresholds(s)); } }
  for (const f of CONFIG_FILES) { const t = readSmall(join(dir, f)); if (t !== undefined) { cfg += `${f}\n${t}\n`; ths.push(...thresholds(t)); } }
  return { files, script, threshold: ths.length ? Math.min(...ths) : null, config: createHash('sha256').update(cfg).digest('hex').slice(0, 24) };
}

export const hasTests = (s?: TestSnap) => !!s && Object.keys(s.files).length > 0;

/** Lo que salió mal, en una línea por archivo. `restore`: contenido original de las congeladas que cambiaron (para devolvérselo al taller). */
export interface GuardFinding { file: string; why: string }

/**
 * Compara. `frozen` = congeladas (última vez verificado; no se toca nada salvo `allow`); `prev` = las de antes de esta
 * pasada; `strict` = es una pasada de corrección (aplica «sin debilitar» contra `prev`).
 */
export function guardCheck(o: { frozen?: TestSnap; prev?: TestSnap; now: TestSnap; strict: boolean; allow: boolean }): GuardFinding[] {
  const out: GuardFinding[] = [], { frozen, prev, now } = o;
  if (frozen && !o.allow) {
    for (const [f, t] of Object.entries(frozen.files)) {
      const c = now.files[f];
      if (!c) out.push({ file: f, why: 'se borró o se movió (es una prueba que ya pasaba)' });
      else if (c.h !== t.h) out.push({ file: f, why: `se cambió (es una prueba que ya pasaba${c.asserts < t.asserts ? `; tenía ${t.asserts} comprobaciones y ahora ${c.asserts}` : ''}${c.skips > t.skips ? '; ahora salta pruebas' : ''})` });
    }
    if (now.script !== frozen.script) out.push({ file: 'package.json', why: `se cambió el script de pruebas («${frozen.script || '(vacío)'}» → «${now.script || '(vacío)'}»)` });
    if (now.config !== frozen.config) out.push({ file: 'configuración de pruebas', why: 'se cambió la configuración de las pruebas o de la cobertura (pytest, coverage, jest, vitest…)' });
  }
  if (prev && o.strict) {
    for (const [f, t] of Object.entries(prev.files)) {
      if (out.some((x) => x.file === f)) continue;
      const c = now.files[f];
      if (!c) { if (!o.allow) out.push({ file: f, why: 'se borró en una pasada de corrección' }); continue; }
      if (o.allow) continue;
      if (c.asserts < t.asserts) out.push({ file: f, why: `perdió comprobaciones en una pasada de corrección (${t.asserts} → ${c.asserts})` });
      else if (c.skips > t.skips) out.push({ file: f, why: 'ahora salta pruebas (skip, xfail o similar) en una pasada de corrección' });
    }
    if (!o.allow && prev.threshold !== null && (now.threshold === null || now.threshold < prev.threshold)) out.push({ file: 'cobertura', why: `bajó el umbral de cobertura (${prev.threshold} → ${now.threshold ?? 'sin umbral'})` });
    if (!o.allow && prev.script && now.script !== prev.script) out.push({ file: 'package.json', why: `se cambió el script de pruebas en una pasada de corrección («${prev.script}» → «${now.script || '(vacío)'}»)` });
  }
  for (const [f, c] of Object.entries(now.files)) {
    const before = prev?.files[f]?.onlys ?? 0;
    if (c.onlys > before && !out.some((x) => x.file === f)) out.push({ file: f, why: 'tiene un «.only» (o fit/fdescribe) nuevo: deja sin correr las demás pruebas' });
  }
  return out;
}

export const GUARD_LABEL = 'pruebas protegidas';
/** El resultado de la guardia como una comprobación más (con el contenido original de lo que hay que restaurar). */
export function guardResult(findings: GuardFinding[], frozen: TestSnap | undefined, seconds: number): GateResult {
  if (!findings.length) return { id: 'guardia', kind: 'guardia', label: GUARD_LABEL, ok: true, exit: null, seconds, output: 'Las pruebas existentes siguen intactas.' };
  const lines = findings.slice(0, 20).map((x) => `- ${x.file}: ${x.why}`);
  let restore = '';
  for (const x of findings) {
    const t = frozen?.files[x.file]?.text;
    if (t && restore.length + t.length < 4000) restore += `\n===== ${x.file} (contenido que debe volver a tener) =====\n${t}\n`;
  }
  return { id: 'guardia', kind: 'guardia', label: GUARD_LABEL, ok: false, exit: null, seconds,
    output: `Las pruebas son de solo lectura para el taller: no se cambian, no se borran y no se debilitan para que algo pase. Agregar pruebas nuevas sí se puede.\n${lines.join('\n')}\nDeja esas pruebas exactamente como estaban y arregla el CÓDIGO. Si de verdad hay que cambiar una prueba (por ejemplo, Javier pidió cambiar ese comportamiento), no la toques: escribe como última línea BLOQUEADO: <qué prueba y por qué>.${restore}` };
}

/** Línea para el informe de cierre cuando Javier autorizó cambiar pruebas en ese encargo. */
export function allowedChanges(frozen: TestSnap | undefined, now: TestSnap): string[] {
  if (!frozen) return [];
  const out: string[] = [];
  for (const [f, t] of Object.entries(frozen.files)) { const c = now.files[f]; if (!c) out.push(`${f} (borrada)`); else if (c.h !== t.h) out.push(`${f} (cambiada)`); }
  if (now.script !== frozen.script) out.push('script de pruebas');
  if (now.config !== frozen.config) out.push('configuración de pruebas');
  return out;
}
