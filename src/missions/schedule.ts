import { fromLocal, parseSpec, zoned } from '../routines/routines.service';

/**
 * Programación de los despertares de una misión. Todo puro (sin base ni reloj propio) para probarlo con un reloj simulado.
 *
 * Reglas:
 *  - Entre dos despertares de la misma misión pasan al menos `MIN_GAP_MIN` minutos.
 *  - Un despertar que cae fuera del horario permitido se mueve al INICIO del siguiente horario válido.
 *  - Nada se programa a más de `MAX_AHEAD_DAYS` días.
 */
export const MIN_GAP_MIN = 5, MAX_AHEAD_DAYS = 30, BACKUP_HOURS = 24;

/** Horario permitido, en horas del negocio: de `from` (incluida) a `to` (excluida). from === to = todo el día. */
export interface Hours { from: number; to: number }

/** "7-21" → {from: 7, to: 21}. Admite horarios que cruzan la medianoche ("22-6"). */
export function parseHours(text: unknown, def: Hours = { from: 7, to: 21 }): Hours {
  const m = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(String(text ?? ''));
  if (!m) return def;
  const from = Number(m[1]), to = Number(m[2]);
  return from >= 0 && from <= 23 && to >= 0 && to <= 24 ? { from, to: to % 24 } : def;
}
export const hoursText = (h: Hours) => (h.from === h.to ? 'a cualquier hora' : `de ${h.from}:00 a ${h.to}:00`);

/** ¿Ese instante está dentro del horario permitido? */
export function inHours(d: Date, h: Hours, tz: string): boolean {
  if (h.from === h.to) return true;
  const hour = zoned(d, tz).h;
  return h.from < h.to ? hour >= h.from && hour < h.to : hour >= h.from || hour < h.to;
}
/** El mismo instante si está en horario; si no, el inicio del siguiente horario válido. */
export function nextAllowed(d: Date, h: Hours, tz: string): Date {
  if (inHours(d, h, tz)) return d;
  const z = zoned(d, tz);
  let start = fromLocal(z.y, z.m, z.d, h.from, 0, tz);
  if (start <= d) start = fromLocal(z.y, z.m, z.d + 1, h.from, 0, tz);
  return start;
}
/**
 * Cuándo será de verdad un despertar pedido para `wanted`: nunca antes de `now` + el intervalo mínimo, nunca a más de
 * 30 días, y dentro del horario. `moved` dice si hubo que cambiar lo pedido.
 */
export function settle(wanted: Date, now: Date, h: Hours, tz: string): { at: Date; moved: '' | 'minimo' | 'horario' | 'lejos' } {
  let at = wanted, moved: '' | 'minimo' | 'horario' | 'lejos' = '';
  const min = new Date(now.getTime() + MIN_GAP_MIN * 60_000), max = new Date(now.getTime() + MAX_AHEAD_DAYS * 86_400_000);
  if (Number.isNaN(at.getTime()) || at < min) { at = min; moved = 'minimo'; }
  if (at > max) { at = max; moved = 'lejos'; }
  const ok = nextAllowed(at, h, tz);
  if (ok.getTime() !== at.getTime()) { at = ok; moved = 'horario'; }
  return { at, moved };
}
/** El despertar de respaldo cuando el agente termina sin cerrar. */
export const backupWake = (now: Date, h: Hours, tz: string) => nextAllowed(new Date(now.getTime() + BACKUP_HOURS * 3600_000), h, tz);

/**
 * Lo que pide el agente ("en 90 minutos", "mañana a las 9", "el viernes a las 15:00", una fecha) como un instante.
 * Usa el mismo lector de las rutinas, así el modelo no tiene que saber qué fecha es hoy.
 */
export function parseWhen(a: Record<string, unknown>, now: Date, tz: string): Date | { error: string } {
  const spec = parseSpec({ tipo: 'una_vez', en_minutos: a.en_minutos, hora: a.hora, dia: a.dia, fecha: a.fecha }, now, tz);
  if ('error' in spec) return spec;
  return new Date(spec.when ?? '');
}
/** El inicio del día (medianoche local) al que pertenece `d`: para contar los despertares de hoy. */
export function dayStart(d: Date, tz: string): Date { const z = zoned(d, tz); return fromLocal(z.y, z.m, z.d, 0, 0, tz); }
