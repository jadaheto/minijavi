import { Questions } from '../decisions/decisions.types';

/**
 * Selector de patrón del taller (etapa B). Regla principal de Javier: empezar SIEMPRE con un solo agente y subir de
 * patrón solo cuando haga falta, dejando registrado el motivo. En esta etapa el único patrón que se EJECUTA es
 * `agente_unico`: los demás quedan como "recomendado" (con su motivo) y no se escala solo. Cada etapa siguiente
 * marcará su patrón como listo (`ready`).
 */
export const PATTERNS = {
  agente_unico: { label: 'Agente único', ready: true, stage: 'B', why: 'un solo agente lo puede hacer de principio a fin' },
  tuberia: { label: 'Tubería', ready: true, stage: 'C', why: 'necesita un paso previo antes de construir: investigar, o revisar el proyecto y proponer un plan' },
  paralelo: { label: 'Paralelo', ready: true, stage: 'D', why: 'pide varias versiones completas del mismo encargo para comparar y elegir una' },
  orquestador: { label: 'Orquestador', ready: true, stage: 'D', why: 'hay que averiguar varias cosas independientes (varios temas o muchos archivos) antes de hacer el trabajo' },
  evaluador: { label: 'Evaluador-optimizador', ready: true, stage: 'E', why: 'pide mejorar el resultado hasta cumplir una meta que se puede comprobar' },
} as const;
export type Pattern = keyof typeof PATTERNS;
export const PATTERN_KEYS = Object.keys(PATTERNS) as Pattern[];
/** Tamaño del encargo según el selector: decide cuántos pasos se le dan. */
export const SIZES = ['pequeño', 'normal', 'exigente'] as const;

export interface Selection {
  /** El patrón con el que se EJECUTA. */
  pattern: Pattern;
  /** El que el selector (o Javier) habría querido y todavía no existe. */
  suggested?: Pattern;
  reason: string;
  /** Quién lo eligió: una regla fija, el selector (capa de decisiones), Javier en el encargo, el patrón fijo del proyecto, o nadie (por defecto). */
  by: 'regla' | 'selector' | 'javier' | 'proyecto' | 'defecto';
  forced: boolean;
  /** 0 pequeño · 1 normal · 2 exigente. */
  size: number;
  /** Con patrón «tubería»: cuál nombró el selector (investigar | auditar). Sin dato, se decide por el encargo. */
  pipe?: string;
  decision?: number | null;
}

const plain = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const ALIASES: [RegExp, Pattern][] = [
  [/^(agente unico|agente|unico|un solo agente|un agente|simple)$/, 'agente_unico'],
  [/^(tuberia|cadena|encadenado|pasos|por pasos)$/, 'tuberia'],
  [/^(paralelo|en paralelo|paralelizacion)$/, 'paralelo'],
  [/^(orquestador|orquestador trabajadores|orquestado)$/, 'orquestador'],
  [/^(evaluador|evaluador optimizador|optimizador)$/, 'evaluador'],
];
/** El patrón que nombra un texto ("agente único", "tubería"…), o nada si no es uno de la lista. */
export function patternKey(v: unknown): Pattern | undefined {
  const t = plain(v); if (!t) return undefined;
  if ((PATTERN_KEYS as string[]).includes(t.replace(/ /g, '_'))) return t.replace(/ /g, '_') as Pattern;
  return ALIASES.find(([re]) => re.test(t))?.[1];
}
const size = (n: unknown) => (Number.isFinite(Number(n)) ? Math.max(0, Math.min(SIZES.length - 1, Math.round(Number(n)))) : 1);

/** Deja la elección en algo ejecutable: un patrón que aún no existe se anota como recomendado y se trabaja con agente único. */
export function settle(want: Pattern, by: Selection['by'], reason: string, sz: unknown, forced = false, decision?: number | null): Selection {
  const s: Selection = { pattern: want, reason: reason.slice(0, 240), by, forced, size: size(sz), ...(decision !== undefined ? { decision } : {}) };
  if (PATTERNS[want].ready) return s;
  return { ...s, pattern: 'agente_unico', suggested: want, reason: `${reason} El patrón «${PATTERNS[want].label}» todavía no está disponible (llega en la etapa ${PATTERNS[want].stage}): se trabaja con un solo agente.`.slice(0, 240) };
}

/**
 * Lo que se decide SIN preguntarle a nadie, en este orden: lo que pidió Javier en el encargo, el patrón fijo del proyecto
 * y las formas de trabajo que ya son fijas en código (bocetos y agentes ADK). `sized` = ya se sabe también el tamaño.
 */
export function preselect(task: string, o: { forced?: unknown; project?: unknown; kind?: 'adk' } = {}): { sel: Selection; sized: boolean } | undefined {
  const asked = patternKey(o.forced);
  if (asked) return { sel: settle(asked, 'javier', 'Javier pidió esta forma de trabajo para el encargo.', 1, true), sized: false };
  const fixed = patternKey(o.project);
  if (fixed) return { sel: settle(fixed, 'proyecto', 'Es el patrón fijo de este proyecto (se puso en el panel).', 1, true), sized: false };
  if (o.kind === 'adk') return { sel: settle('agente_unico', 'regla', 'Agente ADK desde la plantilla: un solo agente sigue los pasos de la plantilla.', 2), sized: true };
  if (/^Encargo de BOCETOS/.test(task)) return { sel: settle('agente_unico', 'regla', 'Bocetos: tres propuestas en una sola pasada.', 1), sized: true };
  return undefined;
}

/** Sin capa de decisiones, o si no respondió: un solo agente, tamaño normal. */
export const defaultSelection = (): Selection => settle('agente_unico', 'defecto', 'Nadie eligió: se empieza con un solo agente.', 1);

/** La elección a partir de lo que respondió la capa de decisiones (`forma` y `tamano` de `patron_taller`). */
export function fromAnswers(a: { forma?: { value: unknown; by: string }; tamano?: { value: unknown; by: string }; tuberia?: { value: unknown; by: string } }, decision: number | null, keep?: Selection): Selection {
  const sz = a.tamano && a.tamano.by !== 'defecto' ? a.tamano.value : 1;
  const pipe = a.tuberia && a.tuberia.by !== 'defecto' && typeof a.tuberia.value === 'string' ? { pipe: a.tuberia.value } : {};
  if (keep) return { ...keep, size: size(sz), decision, ...(keep.pattern === 'tuberia' ? pipe : {}) }; // el patrón ya venía fijado (Javier o el proyecto): solo se toma el tamaño
  if (!a.forma || a.forma.by === 'defecto') return { ...defaultSelection(), size: size(sz), decision };
  const want = patternKey(a.forma.value) ?? 'agente_unico';
  return { ...settle(want, 'selector', `El selector vio que ${PATTERNS[want].why}.`, sz, false, decision), ...(want === 'tuberia' ? pipe : {}) };
}

/** En una frase para Javier (aviso hablado, Telegram): solo cuando hay algo que contar. */
export function selectionNote(s?: Pick<Selection, 'pattern' | 'suggested' | 'forced' | 'by'>): string {
  if (!s) return '';
  if (s.suggested) return s.by === 'selector'
    ? `El selector cree que este encargo iría mejor con el patrón ${PATTERNS[s.suggested].label}, que todavía no existe; se hizo con un solo agente.`
    : `Se pidió el patrón ${PATTERNS[s.suggested].label}, que todavía no existe; se hizo con un solo agente.`;
  return '';
}

/** Preguntas del tipo de decisión `patron_taller`. Cada una pide una sola cosa. */
export const PATTERN_QUESTIONS = {
  forma: { type: 'choice', ask: '¿Cuál es la forma MÁS SIMPLE de trabajo que sirve para este encargo de programación? En la duda, un solo agente.', fallback: 'agente_unico',
    options: {
      agente_unico: 'Un solo agente lo hace de principio a fin: un cambio, una página, un sitio sencillo, un script, una aplicación pequeña',
      tuberia: 'Hace falta un paso previo antes de construir: INVESTIGAR en internet (solo si el encargo pide expresamente averiguar algo fuera del proyecto), o REVISAR A FONDO un proyecto que ya existe y proponer un plan antes de un cambio grande (rediseñarlo, reorganizarlo, migrarlo, corregir varios problemas a la vez)',
      paralelo: 'El encargo pide expresamente VARIAS VERSIONES completas de lo mismo para comparar y elegir una ("hazme tres versiones")',
      orquestador: 'Antes de hacer el trabajo hay que AVERIGUAR varias cosas independientes entre sí (varios temas, varios competidores, muchos archivos que leer), que varias personas podrían investigar a la vez',
      evaluador: 'El encargo pide expresamente seguir mejorando HASTA cumplir una meta comprobable ("hasta que el revisor lo apruebe", "hasta que no queden problemas de…", "que pese menos de…")',
    } },
  tuberia: { type: 'choice', ask: 'Si este encargo necesitara un paso previo antes de construir, ¿cuál sería?', fallback: 'investigar',
    options: {
      investigar: 'Averiguar algo en internet: datos reales, competidores, ejemplos, documentación de una herramienta',
      auditar: 'Revisar a fondo un proyecto que YA existe y proponer un plan de cambios para que el dueño lo apruebe: rediseñar, reorganizar, migrar o corregir varios problemas',
    } },
  tamano: { type: 'score', ask: '¿Qué tan grande es este encargo de programación para quien lo va a hacer? En la duda entre dos niveles, el mayor.', fallback: 1,
    levels: ['Pequeño: un cambio puntual de texto, color o estilo, o un archivo corto, sin lógica que pensar',
      'Normal: una página o un sitio sencillo, un script o un cambio con varios pasos claros',
      'Exigente: una aplicación con lógica, varias partes que deben encajar, depurar algo difícil o un trabajo largo'] },
} satisfies Questions;
