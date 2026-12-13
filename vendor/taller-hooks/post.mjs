#!/usr/bin/env node
// Gancho del taller DESPUÉS de cada edición (PostToolUse de Edit / Write). Comprueba el archivo recién tocado con lo que el
// proyecto tenga: sintaxis siempre; formato, lint y tipos solo si el proyecto ya trae esas herramientas instaladas. No
// cambia ningún archivo. Si algo falla sale con código 2 y el modelo recibe qué corregir.
import { appendFileSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TAG = '[taller]';
/** Anota lo que pasó en el archivo de la pasada (solo una cuenta para el registro del servidor). */
export function note(k, tool, why) { const f = process.env.TALLER_HOOK_LOG; if (!f) return; try { appendFileSync(f, JSON.stringify({ k, tool, why: String(why).slice(0, 200) }) + '\n'); } catch { /* sin registro no pasa nada */ } }
const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
const ENV = { PATH: process.env.PATH, LANG: 'C.UTF-8', CI: '1', NO_COLOR: '1' }; // sin las credenciales con que corre Claude Code
const run = (cmd, args, cwd, ms) => { const r = spawnSync(cmd, args, { cwd, env: ENV, encoding: 'utf8', timeout: ms, maxBuffer: 2_000_000 }); return { ok: r.status === 0, timeout: r.error?.code === 'ETIMEDOUT', missing: r.error?.code === 'ENOENT', out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }; };
const tail = (s, n = 900) => (s.length > n ? `…${s.slice(-n)}` : s);
const has = (dir, names) => names.some((n) => existsSync(join(dir, n)));

/** Comprobaciones del archivo. Devuelve la lista de problemas (vacía si todo bien). `budgetMs` = tiempo total. */
export function inspect(file, cwd, budgetMs = 25_000, adkVenv = '') {
  const problems = [], t0 = Date.now(), left = () => Math.max(1500, budgetMs - (Date.now() - t0)), ext = extname(file).toLowerCase(), rel = relative(cwd, file);
  if (!existsSync(file) || real(file) !== file && !real(file).startsWith(real(cwd) + sep)) return problems;
  const bin = (n) => join(cwd, 'node_modules', '.bin', n);
  // 1. Sintaxis: siempre, con lo que trae el sistema.
  if (ext === '.json') { try { JSON.parse(readFileSync(file, 'utf8')); } catch (e) { problems.push(`${rel} no es JSON válido: ${String(e.message).slice(0, 200)}`); } }
  if (['.js', '.mjs', '.cjs'].includes(ext)) { const r = run(process.execPath, ['--check', file], cwd, Math.min(8000, left())); if (!r.ok && !r.timeout) problems.push(`${rel} tiene un error de sintaxis:\n${tail(r.out, 500)}`); }
  if (ext === '.py') { const r = run('python3', ['-m', 'py_compile', file], cwd, Math.min(8000, left())); if (!r.ok && !r.timeout && !r.missing) problems.push(`${rel} tiene un error de sintaxis:\n${tail(r.out, 500)}`); }
  if (problems.length) return problems; // con la sintaxis rota, lo demás solo hace ruido
  // 2. Formato y lint: solo si el proyecto ya los tiene instalados y configurados.
  if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.html', '.json', '.md'].includes(ext) && existsSync(bin('prettier')) && has(cwd, ['.prettierrc', '.prettierrc.json', '.prettierrc.js', '.prettierrc.cjs', '.prettierrc.yml', '.prettierrc.yaml', 'prettier.config.js', 'prettier.config.cjs', 'prettier.config.mjs'])) {
    const r = run(bin('prettier'), ['--check', file], cwd, Math.min(10_000, left())); if (!r.ok && !r.timeout) problems.push(`${rel} no cumple el formato del proyecto. Corre: npx prettier --write ${rel}`);
  }
  if (['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx'].includes(ext) && existsSync(bin('eslint')) && has(cwd, ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', '.eslintrc.yml'])) {
    const r = run(bin('eslint'), ['--no-warn-ignored', file], cwd, Math.min(15_000, left())); if (!r.ok && !r.timeout) problems.push(`El lint del proyecto marca ${rel}:\n${tail(r.out)}`);
  }
  if (ext === '.py') {
    const ruff = [adkVenv && join(adkVenv, 'bin', 'ruff'), join(cwd, '.venv', 'bin', 'ruff')].find((p) => p && existsSync(p));
    if (ruff && has(cwd, ['pyproject.toml', 'ruff.toml', '.ruff.toml'])) {
      const l = run(ruff, ['check', file], cwd, Math.min(10_000, left())); if (!l.ok && !l.timeout) problems.push(`ruff marca ${rel}:\n${tail(l.out)}`);
      const f = run(ruff, ['format', '--check', file], cwd, Math.min(8000, left())); if (!f.ok && !f.timeout) problems.push(`${rel} no cumple el formato. Corre: ruff format ${rel}`);
    }
  }
  // 3. Tipos: solo si el proyecto trae TypeScript y su tsconfig. Es lo más lento: si no alcanza el tiempo se omite (las comprobaciones del final lo cubren).
  if (['.ts', '.tsx'].includes(ext) && existsSync(bin('tsc')) && existsSync(join(cwd, 'tsconfig.json')) && left() > 6000) {
    const r = run(bin('tsc'), ['--noEmit', '-p', '.'], cwd, left()); if (!r.ok && !r.timeout) problems.push(`La verificación de tipos falla:\n${tail(r.out)}`);
  }
  return problems;
}

const main = () => {
  let ev; try { ev = JSON.parse(readFileSync(0, 'utf8')); } catch { process.exit(0); }
  const file = ev?.tool_input?.file_path, cwd = real(String(ev?.cwd || process.cwd()));
  if (typeof file !== 'string' || !file) process.exit(0);
  const problems = inspect(real(resolve(cwd, file)), cwd, 25_000, process.env.TALLER_ADK_VENV || '');
  if (!problems.length) process.exit(0);
  note('aviso', ev.tool_name, problems[0]);
  process.stderr.write(`${TAG} El archivo se guardó, pero hay que corregirlo antes de seguir:\n- ${problems.join('\n- ')}\n`); process.exit(2);
};
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) main();
