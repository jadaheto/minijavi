import type { PrintStat } from './fingerprint';

/**
 * Síntoma → pieza (H5 del arnés, aprobada por Javier el 2026-12-16): con lo que pasó en el taller en los últimos días
 * (por qué pararon los encargos, qué tipo de fallo se repite, qué dijo el revisor, qué se negó) dice qué pieza del arnés
 * conviene ajustar y cómo. Son reglas fijas en código: no hay modelo de por medio y no cambia nada solo.
 */
export type Piece = 'postura' | 'contrato' | 'callejones' | 'oraculo' | 'huellas' | 'guardia' | 'gate' | 'muros' | 'memoria' | 'cuenta';
export const PIECE_LABEL: Record<Piece, string> = {
  postura: 'Postura (instrucciones y cupos)', contrato: 'Contrato del proyecto', callejones: 'Callejones sin salida', oraculo: 'Oráculo (comprobaciones)',
  huellas: 'Huellas de fallos', guardia: 'Guardia de pruebas', gate: 'Gate (lo que se niega)', muros: 'Muros (tiempo y límites)', memoria: 'Memoria de correcciones', cuenta: 'Fuera del arnés (cuenta o servicio)',
};
export interface Symptom { id: string; piece: Piece; piece_label: string; symptom: string; count: number; detail: string; action: string }
export interface SymptomInput { runs: number; stops: Record<string, number>; reviews: Record<string, number>; prints: PrintStat[]; denied: number }

const shown = (sig: string) => sig.replace(/^(<ruta>|<archivo>):?\s*/, '').slice(0, 90);

export function diagnose(x: SymptomInput): Symptom[] {
  const out: Symptom[] = [], st = (k: string) => Number(x.stops[k] ?? 0);
  const add = (id: string, piece: Piece, symptom: string, count: number, detail: string, action: string) => out.push({ id, piece, piece_label: PIECE_LABEL[piece], symptom, count, detail, action });
  // 1) Un mismo tipo de fallo en varios encargos que el taller NO arregla solo: hace falta una regla, no más pasadas.
  for (const p of x.prints.filter((p) => p.runs >= 3 && p.fixed / p.runs < 0.5).slice(0, 3))
    add(`fallo-sin-arreglo-${p.key}`, 'memoria', 'El mismo fallo se repite y el taller casi nunca lo arregla solo', p.runs, `«${shown(p.sig)}» (${p.gate}): ${p.runs} encargos, lo arregló en ${p.fixed}.`,
      'Si es algo que tú quieres de una forma, déjalo como regla del contrato de ese proyecto (con comprobación). Si pasa en varios proyectos, conviene una regla o guía del taller: pídemelo.');
  // 2) Fallo repetido que sí arregla, pero gastando pasadas: prevenirlo desde la primera.
  for (const p of x.prints.filter((p) => p.runs >= 3 && p.fixed / p.runs >= 0.5).slice(0, 3))
    add(`fallo-repetido-${p.key}`, 'postura', 'Un fallo que el taller arregla, pero que comete una y otra vez', p.runs, `«${shown(p.sig)}» (${p.gate}): ${p.runs} encargos, arreglado en ${p.fixed}; cada vez cuesta una pasada más.`,
      'Conviene decírselo desde el principio: una regla del contrato del proyecto o una línea en las instrucciones del taller, para que no lo cometa en la primera pasada.');
  // 3) Corrige y vuelve a fallar en lo mismo hasta rendirse.
  const stuck = st('sin_progreso') + st('pasadas');
  if (stuck >= 2) add('atascado', 'callejones', 'Encargos que se rinden: corrigen y vuelven a fallar en lo mismo', stuck, `${st('sin_progreso')} sin progreso y ${st('pasadas')} al tope de pasadas.`,
    'Mira en «Fallos por tipo» cuál comprobación los detiene. Los callejones sin salida ya evitan repetir lo mismo; si sigue, ese encargo necesita una decisión tuya o dividirse en partes.');
  // 4) Se detienen pidiendo decisiones de Javier.
  if (st('bloqueado') >= 2) add('bloqueado', 'contrato', 'Encargos que se detienen a pedir una decisión tuya', st('bloqueado'), `${st('bloqueado')} encargos cerraron con BLOQUEADO.`,
    'Lee qué preguntaron. Si son decisiones que valen para todo el proyecto (colores, tipografías, qué no usar), déjalas en su contrato y no te las volverá a preguntar.');
  // 5) Se quedan sin pasos.
  if (st('pasos') >= 2) add('pasos', 'postura', 'Encargos que llegan al límite de pasos', st('pasos'), `${st('pasos')} encargos se detuvieron por el límite de pasos.`,
    'Si eran encargos grandes clasificados como pequeños o normales, sube TALLER_PASOS para ese tamaño o pide el encargo por partes. Si terminaban al decir «sí, sigue», el límite está cumpliendo su papel.');
  // 6) Se acaba el tiempo.
  if (st('tiempo') >= 1) add('tiempo', 'muros', 'Encargos que se quedan sin tiempo', st('tiempo'), `${st('tiempo')} encargos agotaron TALLER_MAX_MINUTES.`,
    'Divide el encargo, o sube TALLER_MAX_MINUTES si de verdad es largo (los agentes ADK ya tienen su propio tope).');
  // 7) Pasan las comprobaciones pero el revisor no aprueba: el oráculo es flojo para ese tipo de encargo.
  const rej = Number(x.reviews.rechazar ?? 0);
  if (rej >= 2) add('revisor', 'oraculo', 'Pasa las comprobaciones pero el revisor lo rechaza', rej, `El revisor independiente recomendó rechazar ${rej} encargos.`,
    'Las comprobaciones no están viendo lo que el revisor ve. Pide esos encargos con una meta («hasta que el revisor lo apruebe») o agrega reglas comprobables al contrato.');
  // 8) Nadie comprobó.
  if (st('sin_comprobar') >= 2) add('sin-comprobar', 'oraculo', 'Encargos terminados que nadie comprobó', st('sin_comprobar'), `${st('sin_comprobar')} encargos sin sitio ni pruebas que revisar.`,
    'Pide que el proyecto tenga un script de pruebas («déjale pruebas»), o ponle reglas comprobables en el contrato: si no, «terminado» solo es lo que dice el modelo.');
  // 9) Tocar pruebas protegidas.
  const guard = x.prints.filter((p) => p.gate === 'guardia').reduce((n, p) => n + p.runs, 0);
  if (guard >= 1) add('guardia', 'guardia', 'El taller intentó tocar pruebas protegidas', guard, `${guard} ${guard === 1 ? 'encargo' : 'encargos'} con cambios en pruebas que ya pasaban.`,
    'La guardia lo frenó. Si cambiaste a propósito cómo funciona algo, dale permiso al encargo («sí, puede cambiar las pruebas»); si no, va bien.');
  // 10) Rompe el contrato en la primera pasada.
  const ctr = x.prints.filter((p) => p.gate === 'contrato').reduce((n, p) => n + p.runs, 0);
  if (ctr >= 2) add('contrato', 'contrato', 'Rompe reglas del contrato en la primera pasada', ctr, `${ctr} encargos fallaron la comprobación del contrato.`,
    'La comprobación lo corrige, pero gasta una pasada. Revisa que la regla esté escrita claro (qué no usar y qué usar en su lugar).');
  // 11) Pide muchas cosas que no se permiten.
  if (x.denied >= 5) add('negado', 'gate', 'El taller pide muchas cosas que no se le permiten', x.denied, `${x.denied} acciones negadas por los ganchos.`,
    'Mira en el proyecto qué negó. Si alguna era legítima (por ejemplo, una herramienta que de verdad necesita), se puede ajustar; si era descargar con curl o salir del proyecto, el muro está haciendo su trabajo.');
  // 12) Lo que no es del arnés.
  if (st('fallo') >= 2) add('fallo', 'cuenta', 'Claude Code no pudo trabajar', st('fallo'), `${st('fallo')} encargos terminaron en fallo.`,
    'Suele ser la cuenta (límite de la suscripción, credencial) o la red, no el arnés. Mira el informe del encargo; el respaldo de OpenAI cubre los límites de la suscripción.');
  return out.sort((a, b) => b.count - a.count);
}

/** La tabla fija síntoma → pieza (para la guía y el panel). */
export const SYMPTOM_TABLE: { symptom: string; piece: Piece }[] = [
  { symptom: 'Un fallo se repite y no lo arregla solo', piece: 'memoria' },
  { symptom: 'Un fallo se repite aunque lo arregla', piece: 'postura' },
  { symptom: 'Se rinde: sin progreso o tope de pasadas', piece: 'callejones' },
  { symptom: 'Se detiene a pedir decisiones', piece: 'contrato' },
  { symptom: 'Llega al límite de pasos', piece: 'postura' },
  { symptom: 'Se queda sin tiempo', piece: 'muros' },
  { symptom: 'Pasa las comprobaciones pero el revisor lo rechaza', piece: 'oraculo' },
  { symptom: 'Termina sin que nadie lo compruebe', piece: 'oraculo' },
  { symptom: 'Intenta tocar pruebas protegidas', piece: 'guardia' },
  { symptom: 'Rompe el contrato en la primera pasada', piece: 'contrato' },
  { symptom: 'Pide muchas cosas que no se permiten', piece: 'gate' },
  { symptom: 'Claude Code no pudo trabajar', piece: 'cuenta' },
];
