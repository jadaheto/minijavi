#!/usr/bin/env node
// Gancho del taller ANTES de cada herramienta (PreToolUse de Claude Code). Lee el JSON del evento por la entrada y, si
// hay que bloquear, sale con código 2 y el motivo por la salida de error: eso es lo que ve el modelo, así que cada
// mensaje dice qué corregir. No es una barrera de seguridad completa (un programa puede abrir la red por su cuenta):
// es una regla que enseña. El aislamiento de verdad es el usuario `taller` y el entorno sin claves.
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TAG = '[taller]';
/** Anota lo que pasó en el archivo de la pasada (solo una cuenta para el registro del servidor). */
export function note(k, tool, why) { const f = process.env.TALLER_HOOK_LOG; if (!f) return; try { appendFileSync(f, JSON.stringify({ k, tool, why: String(why).slice(0, 200) }) + '\n'); } catch { /* sin registro no pasa nada */ } }
const SECRETS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /ghp_[A-Za-z0-9]{30,}/, /github_pat_[A-Za-z0-9_]{40,}/, /gh[ousr]_[A-Za-z0-9]{30,}/, /sk-ant-[A-Za-z0-9_-]{20,}/, /sk-[A-Za-z0-9]{32,}/,
  /AKIA[0-9A-Z]{16}/, /xox[baprs]-[A-Za-z0-9-]{10,}/, /AIza[0-9A-Za-z_-]{35}/, /EAA[A-Za-z0-9]{60,}/, /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/];
const NET = ['curl', 'wget', 'nc', 'ncat', 'netcat', 'telnet', 'ssh', 'scp', 'sftp', 'ftp', 'rsync'];
// Ruta real aunque el archivo todavía no exista: se resuelve la carpeta más cercana que sí existe (así un enlace no sirve de atajo).
const real = (p) => { let cur = resolve(p), rest = ''; for (let i = 0; i < 64; i++) { try { return rest ? join(realpathSync(cur), rest) : realpathSync(cur); } catch { const up = dirname(cur); if (up === cur) break; rest = rest ? join(basename(cur), rest) : basename(cur); cur = up; } } return resolve(p); };
const inside = (root, p) => p === root || p.startsWith(root + sep);

/** Herramientas que gastan: subagentes y consultas a la web. Tienen tope por encargo (lo pone el servidor en el entorno). */
export const SPEND = { Agent: 'agentes', Task: 'agentes', WebSearch: 'web', WebFetch: 'web' };
/** ¿Se pasó del tope? `used` = cuántas llevaba esta pasada (del archivo de notas); `left` = las que quedan en el encargo ('' = sin tope). */
export function overCap(tool, used, left) {
  const kind = SPEND[tool]; if (!kind || left === '' || left === undefined || !Number.isFinite(Number(left))) return '';
  if (used < Number(left)) return '';
  return kind === 'agentes' ? 'Ya se usaron los subagentes permitidos en este encargo. Sigue tú mismo con lo que falta, sin repartirlo, y dilo en el informe.'
    : 'Ya se hicieron las consultas a la web permitidas en este encargo. Sigue con lo que ya sabes y con lo que hay en el proyecto, y di en el informe qué dato te faltó.';
}
/**
 * Límite de pasos de la pasada (etapa B2). Un paso = una herramienta que se deja correr. `done` = pasos ya dados;
 * `limit` = los permitidos ('' o 0 = sin límite). Al llegar, no corre nada más: el modelo debe cerrar con su informe.
 */
export function overSteps(done, limit) {
  if (limit === '' || limit === undefined || !Number.isFinite(Number(limit)) || Number(limit) <= 0) return '';
  if (done < Number(limit)) return '';
  return `Llegaste al límite de ${Number(limit)} pasos de este encargo. NO uses más herramientas: termina AHORA con tu informe en texto (qué alcanzaste a hacer, qué falta y qué harías después). Javier decide si se sigue.`;
}
const stepsSoFar = () => { const f = process.env.TALLER_HOOK_LOG; if (!f) return 0; try { return readFileSync(f, 'utf8').split('\n').filter((l) => l.includes(`"k":"paso"`)).length; } catch { return 0; } };
const usedSoFar = (kind) => { const f = process.env.TALLER_HOOK_LOG; if (!f) return 0; try { return readFileSync(f, 'utf8').split('\n').filter((l) => l.includes(`"k":"uso"`) && l.includes(`"why":"${kind}"`)).length; } catch { return 0; } };

/** Decide sobre una llamada. Devuelve el motivo del bloqueo o '' si puede correr. `libs` = carpetas que el taller puede LEER fuera del proyecto (librerías y guías), separadas como en PATH. */
export function judge(ev, libs = '', only = '') {
  const tool = String(ev?.tool_name ?? ''), input = ev?.tool_input ?? {}, cwd = real(String(ev?.cwd || process.cwd()));
  // Paso de una tubería que solo puede escribir UN archivo (por ejemplo, el que investiga): ni comandos, ni subagentes, ni otro archivo.
  if (only) {
    if (tool === 'Bash' || tool === 'Agent' || tool === 'Task' || tool === 'NotebookEdit') return `En este paso de la tubería no se usa ${tool}: solo se investiga y se escribe ${only}.`;
    if (tool === 'Write' || tool === 'Edit' || tool === 'MultiEdit') {
      const raw = String(input.file_path ?? ''), p = raw ? real(isAbsolute(raw) ? raw : resolve(cwd, raw)) : '';
      if (p !== real(resolve(cwd, only))) return `En este paso de la tubería el único archivo que puedes escribir es ${only}. Lo demás lo hace el paso siguiente.`;
    }
  }
  // Guardia de pruebas: las que ya pasaban quedan de solo lectura (el servidor igual revisa al final lo que cambie por Bash).
  const frozen = String(process.env.TALLER_PRUEBAS_CONGELADAS ?? '').split('\n').filter(Boolean);
  if (frozen.length && (tool === 'Write' || tool === 'Edit' || tool === 'MultiEdit' || tool === 'NotebookEdit')) {
    const raw = String(input.file_path ?? input.notebook_path ?? ''), p = raw ? real(isAbsolute(raw) ? raw : resolve(cwd, raw)) : '';
    const hit = frozen.find((f) => p === real(resolve(cwd, f)));
    if (hit) return `${hit} es una prueba que ya pasaba y está protegida: no se cambia. Arregla el código; puedes agregar pruebas en otro archivo. Si de verdad hay que cambiarla, no la toques y escribe como última línea BLOQUEADO: <qué prueba y por qué>.`;
  }
  const text = JSON.stringify(input);
  if (SECRETS.some((re) => re.test(text))) return 'Lo que ibas a enviar contiene algo con forma de clave o token. No se escribe ni se ejecuta. Si el proyecto necesita una clave, déjala como variable de entorno con un valor de ejemplo vacío en .env.example y dilo en el informe.';
  // Rutas: nada fuera de la carpeta del proyecto (salvo leer las librerías del taller).
  const paths = [input.file_path, input.path, input.notebook_path].filter((p) => typeof p === 'string' && p);
  for (const raw of paths) {
    const p = real(isAbsolute(raw) ? raw : resolve(cwd, raw));
    const reading = tool === 'Read' || tool === 'Glob' || tool === 'Grep';
    if (inside(cwd, p) || (reading && String(libs).split(delimiter).some((l) => l && inside(real(l), p)))) {
      if (!reading && /(^|\/)\.claude(\/|$)/.test(p.slice(cwd.length))) return 'La carpeta .claude del proyecto no se modifica: los ajustes de Claude Code los pone el servidor.';
      continue;
    }
    return `La ruta ${raw} está fuera de la carpeta del proyecto. Trabaja solo dentro de ${cwd}; ${reading ? 'lo único que puedes leer fuera son las guías y las librerías del taller' : 'no escribas fuera'}.`;
  }
  if (tool === 'Bash') {
    const cmd = String(input.command ?? ''), words = cmd.split(/[\s;|&()`'"<>$={}]+/).filter(Boolean).map((w) => w.split('/').pop());
    const net = words.find((w) => NET.includes(w));
    if (net) return `No se permite «${net}» en el taller: Bash no descarga ni se conecta a otros equipos. Para leer una página usa WebFetch; para dependencias usa npm install dentro del proyecto.`;
    if (/\bgit\b[^;|&]*\b(push|remote\s+(add|set-url))\b/.test(cmd)) return 'El taller no sube nada a GitHub: la publicación la hace Javier desde el panel. Deja los cambios en la carpeta y dilo en el informe.';
    if (/\bnpm\b[^;|&]*\bpublish\b/.test(cmd)) return 'No se publican paquetes desde el taller.';
    if (/\b(npm|pnpm|yarn)\b[^;|&]*(\s-g\b|\s--global\b|\bglobal\s+add\b)/.test(cmd) || /\bpip3?\b[^;|&]*\binstall\b[^;|&]*\s--user\b/.test(cmd)) return 'No se instala nada global: instala las dependencias dentro del proyecto (npm install sin -g).';
    if (/(^|[\s;|&(])(sudo|su|doas)(\s|$)/.test(cmd)) return 'No hay permisos de administrador en el taller. Resuélvelo dentro del proyecto o dilo en el informe.';
    if (/\/proc\/\d+\/environ|\/proc\/self\/environ|\/etc\/claude-code|\/app\/data\b|\/app\/\.env|(^|[\s"'=])~?\/?\.claude\/settings/.test(cmd)) return 'Ese comando toca archivos del servidor que no son del proyecto. Trabaja solo dentro de la carpeta del proyecto.';
  }
  return '';
}

const main = () => {
  let ev; try { ev = JSON.parse(readFileSync(0, 'utf8')); } catch { process.exit(0); } // sin evento legible no se bloquea nada (lo cubren las comprobaciones del final)
  const here = dirname(fileURLToPath(import.meta.url)); let why = judge(ev, process.env.TALLER_LIBS || [resolve(here, '..', '..', 'public', 'vendor'), resolve(here, '..', 'taller-guias')].join(delimiter), process.env.TALLER_SOLO_ESCRIBE || '');
  const kind = SPEND[ev.tool_name];
  if (!why && kind) { why = overCap(ev.tool_name, usedSoFar(kind), kind === 'agentes' ? process.env.TALLER_QUEDAN_AGENTES : process.env.TALLER_QUEDAN_WEB); if (why) { note('tope', ev.tool_name, why); process.stderr.write(`${TAG} NO se ejecutó (${ev.tool_name}). ${why}\n`); process.exit(2); } if (!overSteps(stepsSoFar(), process.env.TALLER_PASOS)) note('uso', ev.tool_name, kind); }
  if (!why) {
    // Lo que sí va a correr cuenta como un paso; lo bloqueado arriba no gasta.
    const over = overSteps(stepsSoFar(), process.env.TALLER_PASOS);
    if (over) { note('limite', ev.tool_name, over); process.stderr.write(`${TAG} NO se ejecutó (${ev.tool_name}). ${over}\n`); process.exit(2); }
    if (process.env.TALLER_PASOS) note('paso', ev.tool_name, '');
    process.exit(0);
  }
  note('bloqueo', ev.tool_name, why);
  process.stderr.write(`${TAG} NO se ejecutó (${ev.tool_name}). ${why}\n`); process.exit(2);
};
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) main();
