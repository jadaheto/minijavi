#!/usr/bin/env node
// Guardián de Claude Code para este repositorio (2026-12-28). Corre ANTES de cada herramienta (gancho PreToolUse): lee el
// evento por la entrada y, si hay que bloquear, sale con código 2 y el motivo por la salida de error.
// CUALQUIER error del guardián también termina en 2: si no puede decidir, no deja pasar.
//
// Bloquea:
//  1. Editar, mover o borrar los archivos protegidos (límites del fusible, el fusible, la configuración de Claude Code y
//     este gancho), salvo que exista el archivo UNLOCK en la raíz del repositorio. UNLOCK solo lo crea Javier.
//  2. Leer .env, llaves o billeteras.
//  3. Cualquier comando o herramienta con withdraw, transfer, approve, send_order, place_order o swap.
//  4. Crear o borrar UNLOCK o KILL.
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TAG = '[guardián]';
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const norm = (p) => String(p ?? '').replace(/\\/g, '/');

/** Archivos protegidos: por nombre (los límites, estén donde estén) o por el final de su ruta. */
const PROTECTED_NAMES = ['limits.json', 'limits.today.json'];
const PROTECTED_TAILS = ['src/cripto/fuse.ts', '.claude/settings.json', '.claude/settings.local.json'];
export function isProtected(path) {
  const p = norm(path); if (!p) return false;
  return PROTECTED_NAMES.includes(basename(p)) || PROTECTED_TAILS.some((t) => p === t || p.endsWith('/' + t)) || /(^|\/)\.claude\/hooks(\/|$)/.test(p);
}
/** UNLOCK y KILL: nadie los crea ni los borra desde Claude Code. */
export const isSwitch = (path) => ['UNLOCK', 'KILL'].includes(basename(norm(path)));
/** .env (no .env.example), llaves y billeteras. */
const SECRET_FILE = /(^|[\s"'=:/(,])\.env(?!\.example)(\.[\w-]+)?(?=$|[\s"'`;|&)<>,])|llave\.cifrada|\.pem\b|\.p12\b|\.keystore\b|id_(rsa|ed25519|ecdsa)\b|keypair[\w.-]*\.json|wallet[\w.-]*\.(json|key|dat)|billetera[\w.-]*\.(json|key)|(^|\/)\.ssh\//i;
export const isSecret = (text) => SECRET_FILE.test(String(text ?? ''));
/** Palabras que mueven dinero: ni en un comando ni en el nombre de una herramienta. */
const MONEY = /(withdraw|transfer|approve|send_order|place_order|swap)/i;
export const moneyWord = (text) => MONEY.exec(String(text ?? ''))?.[1]?.toLowerCase() ?? '';

const PROTECTED_IN_TEXT = /limits(\.today)?\.json|src\/cripto\/fuse\.ts|(^|[\s"'/])fuse\.ts|\.claude\/(settings(\.local)?\.json|hooks)/;
const SWITCH_IN_TEXT = /(^|[^A-Za-z0-9_])(UNLOCK|KILL)(?![A-Za-z0-9_])/;
// Lo que cambia archivos desde la consola. Un intérprete (python, node, perl…) cuenta: puede escribir lo que quiera.
const MUTATES = /(^|[\s;&|(`])(rm|mv|cp|tee|truncate|chmod|chown|chflags|ln|install|touch|dd|rsync|patch|unlink|shred|ed|ex|vi|vim|nano|python3?|node|perl|ruby|php|osascript|awk)(?=$|[\s;&|)])|sed\s+(-[a-zA-Z]*i|--in-place)|git\s+(checkout|restore|reset|stash|apply|rm|mv|clean|revert|merge|pull|rebase|cherry-pick)\b|>>?|\bopen\(/;
const harmlessRedirects = (c) => c.replace(/\d?>>?\s*\/dev\/null/g, ' ').replace(/[12]>&[12]/g, ' ').replace(/&>\s*\/dev\/null/g, ' ');

/** La decisión: '' = pasa; si no, el motivo. `unlocked` = existe el archivo UNLOCK. */
export function judge(ev, unlocked = false) {
  const tool = typeof ev?.tool_name === 'string' ? ev.tool_name : '', input = ev?.tool_input && typeof ev.tool_input === 'object' ? ev.tool_input : {};
  if (!tool) return 'evento sin herramienta';
  const w = moneyWord(tool); if (w) return `la herramienta «${tool}» lleva «${w}»: aquí no se mueve dinero`;
  const strings = []; (function walk(v, d) { if (d > 4) return; if (typeof v === 'string') strings.push(v); else if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1)); else if (v && typeof v === 'object') Object.values(v).forEach((x) => walk(x, d + 1)); })(input, 0);
  const paths = [input.file_path, input.notebook_path, input.path].filter((x) => typeof x === 'string' && x);
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    for (const p of paths) {
      if (isSwitch(p)) return `«${basename(norm(p))}» solo lo crea o lo borra Javier, a mano`;
      if (isSecret(p)) return 'no se tocan archivos de claves, llaves ni billeteras';
      if (isProtected(p) && !unlocked) return `«${basename(norm(p))}» está protegido: solo se cambia si Javier deja el archivo UNLOCK en la raíz del repositorio`;
    }
    return '';
  }
  if (['Read', 'Grep', 'Glob'].includes(tool)) { if (strings.some(isSecret)) return 'no se leen .env, llaves ni billeteras'; return ''; }
  if (tool === 'Bash' || tool === 'PowerShell' || /shell|exec|terminal|command/i.test(tool)) {
    const cmd = strings.join('\n');
    const m = moneyWord(cmd); if (m) return `el comando lleva «${m}»: aquí no se mueve dinero`;
    if (isSecret(cmd)) return 'el comando nombra un .env, una llave o una billetera: no se leen';
    if (SWITCH_IN_TEXT.test(cmd)) return 'el comando nombra UNLOCK o KILL: esos archivos solo los crea o los borra Javier, a mano';
    if (!unlocked && PROTECTED_IN_TEXT.test(cmd) && MUTATES.test(harmlessRedirects(cmd))) return 'el comando puede cambiar un archivo protegido (límites, fusible, configuración de Claude Code o este gancho): solo con el archivo UNLOCK que deja Javier';
    return '';
  }
  // Cualquier otra herramienta (conectores, agentes…): las palabras de dinero también cuentan en lo que se le pide.
  if (/^mcp__/.test(tool)) { const m = moneyWord(strings.join('\n')); if (m) return `la petición a «${tool}» lleva «${m}»: aquí no se mueve dinero`; }
  return '';
}

function main() {
  let why = '';
  try {
    const ev = JSON.parse(readFileSync(0, 'utf8'));
    why = judge(ev, existsSync(join(ROOT, 'UNLOCK')));
  } catch (e) { why = `no pude leer el evento (${String(e?.message ?? e).slice(0, 80)})`; }
  if (why) { process.stderr.write(`${TAG} NO se ejecutó: ${why}.\n`); process.exit(2); }
  process.exit(0);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { try { main(); } catch { process.exit(2); } }
