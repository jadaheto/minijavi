import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Ganchos del taller (etapa A2): dos guiones que Claude Code ejecuta antes de cada herramienta y después de cada edición.
 * Documentación de ganchos leída el 2026-12-13 (code.claude.com/docs: hooks, settings, permissions, managed-settings):
 *  - `hooks.PreToolUse` / `hooks.PostToolUse` → [{matcher, hooks: [{type: 'command', command, timeout}]}]; el guion recibe el
 *    evento en JSON por la entrada; salir con código 2 bloquea (antes) o le devuelve el error al modelo (después).
 *  - Corren también con `-p` y dentro de los subagentes.
 *  - En la imagen van en `/etc/claude-code/managed-settings.json` (de root) con `allowManagedHooksOnly`: el taller no puede
 *    agregar ni quitar ganchos. Donde no existe ese archivo (desarrollo) van por `--settings`.
 */
export const HOOKS_DIR = join(__dirname, '..', '..', 'vendor', 'taller-hooks');
/** Guías del taller: se leen a demanda (contexto corto). En la imagen son de root: el taller las lee y no las cambia. */
export const GUIDES_DIR = join(__dirname, '..', '..', 'vendor', 'taller-guias');
export const LIBS_DIR = join(__dirname, '..', '..', 'public', 'vendor');
export const MANAGED_SETTINGS = '/etc/claude-code/managed-settings.json';
const q = (p: string) => JSON.stringify(p);

/** Los ajustes con los dos ganchos, apuntando a los guiones de `dir`. */
export function hookSettings(dir = HOOKS_DIR) {
  return { hooks: {
    PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node ${q(join(dir, 'pre.mjs'))}`, timeout: 10 }] }],
    PostToolUse: [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: `node ${q(join(dir, 'post.mjs'))}`, timeout: 40 }] }],
  } };
}
/** Lo que se agrega a la línea de Claude Code. Vacío si están apagados. */
export function hookArgs(on: boolean): string[] {
  // Van SIEMPRE por la línea de comandos, también donde existe el archivo administrado: si esa versión de Claude Code no
  // lo respetara, los ganchos seguirían puestos (dos ganchos idénticos corren una sola vez).
  return on ? ['--settings', JSON.stringify(hookSettings())] : [];
}
/** Cómo quedan puestos: para el registro del arranque y el panel. */
export function hookMode(on: boolean, managed = MANAGED_SETTINGS): 'apagados' | 'administrados' | 'por línea de comandos' {
  return !on ? 'apagados' : existsSync(managed) ? 'administrados' : 'por línea de comandos';
}

export interface HookNotes { blocked: number; fixed: number; /** negadas por pasar un tope */ capped: number; /** subagentes y consultas web que sí corrieron */ agents: number; web: number; /** pasos que corrieron y herramientas negadas por el límite de pasos */ steps: number; limited: number; items: { k: string; tool: string; why: string }[] }
/** Archivo donde los ganchos anotan lo que bloquearon o avisaron en una pasada (lo escribe el usuario del taller). */
export function openHookLog(): string {
  const file = join(tmpdir(), `taller-ganchos-${randomBytes(8).toString('hex')}.log`);
  try { writeFileSync(file, '', { mode: 0o666 }); chmodSync(file, 0o666); } catch { return ''; }
  return file;
}
/** Lee y borra el archivo de una pasada. Es solo una cuenta para el registro: no decide nada. */
export function readHookLog(file: string): HookNotes {
  const notes: HookNotes = { blocked: 0, fixed: 0, capped: 0, agents: 0, web: 0, steps: 0, limited: 0, items: [] };
  if (!file) return notes;
  try {
    for (const line of readFileSync(file, 'utf8').slice(0, 200_000).split('\n')) {
      if (!line.trim()) continue;
      let e: any; try { e = JSON.parse(line); } catch { continue; }
      if (e?.k === 'paso') { notes.steps++; continue; }
      if (e?.k === 'limite') { notes.limited++; continue; }
      if (e?.k === 'uso') { if (e.why === 'agentes') notes.agents++; else if (e.why === 'web') notes.web++; continue; }
      if (e?.k === 'bloqueo') notes.blocked++; else if (e?.k === 'aviso') notes.fixed++; else if (e?.k === 'tope') notes.capped++; else continue;
      if (notes.items.length < 30) notes.items.push({ k: e.k, tool: String(e.tool ?? '').slice(0, 40), why: String(e.why ?? '').replace(/\s+/g, ' ').slice(0, 200) });
    }
  } catch { /* sin archivo no hay notas */ }
  try { rmSync(file, { force: true }); } catch { /* se borra al reiniciar */ }
  return notes;
}
