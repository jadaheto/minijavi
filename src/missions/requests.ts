import { createHash } from 'node:crypto';

/**
 * Fase 2 de las misiones: una misión puede PROPONER una acción que cambia algo, y solo corre si Javier la aprueba.
 *
 * Lo que hay aquí es puro (sin base ni red): la lista explícita de acciones que se pueden proponer, cómo se validan y
 * se congelan sus datos, la huella que ata lo aprobado a lo ejecutado, y la frase fija con la que Javier decide.
 *
 * Reglas:
 *  - Solo existen las acciones de `MISSION_ACTIONS`. Cada una traduce lo que pide el modelo a los argumentos EXACTOS de
 *    una herramienta del avatar; esos argumentos se guardan y son los que se ejecutan al aprobar (el modelo no vuelve a
 *    intervenir).
 *  - Ninguna le escribe a un tercero, gasta dinero, programa trabajo, ni borra o reemplaza algo.
 */
export interface Prepared { args: Record<string, unknown>; /** Qué se haría, en una línea. */ summary: string; /** El contenido completo que se escribiría (para que Javier lo lea). */ detail: string }
export interface MissionAction {
  /** La herramienta del avatar que la ejecuta. */ tool: string;
  label: string;
  /** Cómo empieza la respuesta de la herramienta cuando SÍ se hizo. Cualquier otra respuesta cuenta como "no se hizo". */
  done: RegExp;
  prepare(a: Record<string, unknown>): Prepared | string;
}
const line = (t: unknown, max: number) => String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (t: unknown, max: number) => String(t ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
export const CONTENT_MAX = 6000;
const LEAD_STATES = ['nuevo', 'contactado', 'en_conversacion', 'cliente', 'descartado'];

export const MISSION_ACTIONS: Record<string, MissionAction> = {
  anotar_idea: {
    tool: 'ideas', label: 'Anotar una idea', done: /^Idea anotada/,
    prepare(a) {
      const t = line(a.texto, 600);
      if (t.length < 8) return 'falta «texto»: la idea a anotar';
      return { args: { accion: 'anotar', texto: t }, summary: 'Anotar una idea en tu lista de ideas', detail: t };
    },
  },
  crear_documento: {
    tool: 'crear_documento', label: 'Crear un documento de Google', done: /^Documento creado/,
    prepare(a) {
      const title = line(a.titulo, 120), content = text(a.contenido, CONTENT_MAX + 1);
      if (title.length < 2) return 'falta «titulo»';
      if (content.length < 30) return 'falta «contenido»: el texto completo del documento';
      if (content.length > CONTENT_MAX) return `el contenido pasa de ${CONTENT_MAX} caracteres: Javier tiene que poder leerlo antes de aprobar; resúmelo`;
      return { args: { titulo: title, contenido: content }, summary: `Crear el documento «${title}» en tu Drive (privado, carpeta «minijavi»), con ${content.length} caracteres`, detail: content };
    },
  },
  agregar_a_documento: {
    tool: 'agregar_a_archivo', label: 'Agregar a un documento que el avatar creó', done: /^Listo: se agregó/,
    prepare(a) {
      const file = line(a.archivo, 120), content = text(a.contenido, CONTENT_MAX + 1);
      if (file.length < 2) return 'falta «archivo»: parte del título del documento';
      if (content.length < 5) return 'falta «contenido»: el texto a agregar';
      if (content.length > CONTENT_MAX) return `el contenido pasa de ${CONTENT_MAX} caracteres; resúmelo`;
      return { args: { archivo: file, tipo: 'documento', contenido: content }, summary: `Agregar ${content.length} caracteres al final del documento «${file}» (solo si lo creó el avatar)`, detail: content };
    },
  },
  actualizar_interesado: {
    tool: 'actualizar_interesado', label: 'Cambiar el estado o la nota de un interesado', done: /^Hecho: el interesado/,
    prepare(a) {
      const n = /^#?\s*(\d{1,9})$/.exec(String(a.interesado ?? '').trim()), state = a.estado === undefined || a.estado === '' ? '' : String(a.estado), note = line(a.nota, 300);
      if (!n) return 'falta «interesado»: su número (por ejemplo "#12"); míralo con ver_interesados';
      if (state && !LEAD_STATES.includes(state)) return `«estado» debe ser uno de: ${LEAD_STATES.join(', ')}`;
      if (!state && !note) return 'falta qué cambiar: «estado» o «nota»';
      return { args: { quien: `#${n[1]}`, ...(state ? { estado: state } : {}), ...(note ? { nota: note } : {}) }, summary: `Interesado #${n[1]}: ${[state ? `pasarlo a «${state.replace(/_/g, ' ')}»` : '', note ? 'agregarle una nota' : ''].filter(Boolean).join(' y ')}`, detail: note };
    },
  },
};

/** La acción de cierre con la que el agente propone. `names`: las acciones disponibles en este servidor. */
export function requestDef(names: string[], notes: unknown) {
  return { type: 'function', function: { name: 'proponer_accion', description:
    'CIERRE: le PROPONES a Javier una acción que cambia algo. NO se ejecuta: le llega para que la apruebe o la rechace, y la misión queda esperando su decisión; en tu próximo despertar sabrás qué decidió y cómo salió. Úsala solo si la misión lo necesita de verdad y escribe los datos completos y exactos: lo que él aprueba es exactamente lo que se ejecuta. ' +
    `Acciones: ${names.map((n) => `${n} (${MISSION_ACTIONS[n].label.toLowerCase()})`).join('; ')}.`,
    parameters: { type: 'object', properties: {
      notas: notes,
      accion: { type: 'string', enum: names },
      motivo: { type: 'string', description: 'Para qué sirve esta acción dentro de la misión (una frase para Javier).' },
      texto: { type: 'string', description: 'anotar_idea: la idea.' },
      titulo: { type: 'string', description: 'crear_documento: el título.' },
      contenido: { type: 'string', description: `crear_documento o agregar_a_documento: el texto completo (máximo ${CONTENT_MAX} caracteres). "# " títulos, "## " subtítulos, "- " viñetas.` },
      archivo: { type: 'string', description: 'agregar_a_documento: parte del título del documento (debe ser uno que tú creaste).' },
      interesado: { type: 'string', description: 'actualizar_interesado: el número del interesado, como "#12".' },
      estado: { type: 'string', enum: LEAD_STATES, description: 'actualizar_interesado: el estado nuevo.' },
      nota: { type: 'string', description: 'actualizar_interesado: la nota a agregar.' },
    }, required: ['notas', 'accion', 'motivo'] } } };
}

/** La huella que ata lo aprobado a lo ejecutado: herramienta + argumentos, con las claves en orden. */
export function requestHash(tool: string, args: Record<string, unknown>): string {
  return createHash('sha256').update(`${tool}\n${JSON.stringify(Object.keys(args).sort().map((k) => [k, args[k]]))}`).digest('hex');
}

const NUMBERS: Record<string, number> = { uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20 };
const FILL = new Set(['javi', 'javier', 'por', 'favor', 'porfa', 'ya', 'oye', 'la', 'el', 'numero', 'de', 'mision', 'misiones', 'si']);
/**
 * ¿La frase ENTERA es la decisión de Javier sobre una solicitud? «aprueba la solicitud 4», «rechaza la solicitud cuatro».
 * La reconoce el código, antes de que la vea un modelo: así ningún texto leído puede provocar una aprobación.
 */
export function requestOrder(said: string): { op: 'aprobar' | 'rechazar'; id: number } | null {
  const w = said.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim().split(' ').filter(Boolean);
  if (w.length < 3 || w.length > 9 || !w.includes('solicitud')) return null;
  const core = w.filter((x) => !FILL.has(x)), m = /^(aprueba|aprobar|apruebo|aprobada|acepta|aceptar|acepto|rechaza|rechazar|rechazo|niega|negar|niego) solicitud (\d{1,7}|[a-z]+)$/.exec(core.join(' '));
  if (!m) return null;
  const id = /^\d+$/.test(m[2]) ? Number(m[2]) : NUMBERS[m[2]];
  if (!id) return null;
  return { op: /^(aprueb|aprob|acept)/.test(m[1]) ? 'aprobar' : 'rechazar', id };
}
