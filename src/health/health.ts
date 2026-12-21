/**
 * Salud de Javier (solo modo dueño). Los datos salen de su iPhone y su Apple Watch: un atajo de la app Atajos lee la app
 * Salud y los envia aqui. Todo en este archivo es puro: que medidas existen, como se lee lo que llega y como se resume.
 *
 * Son datos personales sensibles: no se muestran en sesiones publicas, no van al respaldo diario y el avatar los
 * INFORMA y los compara con el propio historial; no diagnostica ni da consejo medico.
 */
export type MetricKey = keyof typeof METRICS;
type Metric = { label: string; unit: string; min: number; max: number; decimals: number; group: 'actividad' | 'sueno' | 'corazon' | 'cuerpo' | 'presion'; /** como se junta una semana: suma o promedio */ agg: 'sum' | 'avg'; alias?: string[] };

export const METRICS = {
  pasos: { label: 'Pasos', unit: 'pasos', min: 0, max: 200_000, decimals: 0, group: 'actividad', agg: 'sum', alias: ['steps', 'step_count'] },
  energia_kcal: { label: 'Energía activa', unit: 'kcal', min: 0, max: 20_000, decimals: 0, group: 'actividad', agg: 'sum', alias: ['energia', 'active_energy', 'calorias', 'energia_activa', 'energia_activa_kcal', 'calorias_activas', 'kcal'] },
  ejercicio_min: { label: 'Ejercicio', unit: 'min', min: 0, max: 1440, decimals: 0, group: 'actividad', agg: 'sum', alias: ['ejercicio', 'exercise_minutes'] },
  de_pie_h: { label: 'Horas de pie', unit: 'h', min: 0, max: 24, decimals: 0, group: 'actividad', agg: 'avg', alias: ['de_pie', 'stand_hours'] },
  distancia_km: { label: 'Distancia', unit: 'km', min: 0, max: 300, decimals: 1, group: 'actividad', agg: 'sum', alias: ['distancia', 'distance'] },
  sueno_h: { label: 'Sueño', unit: 'h', min: 0, max: 24, decimals: 1, group: 'sueno', agg: 'avg', alias: ['sueno', 'sueño', 'sleep', 'sleep_hours'] },
  ritmo_reposo: { label: 'Ritmo en reposo', unit: 'lpm', min: 20, max: 200, decimals: 0, group: 'corazon', agg: 'avg', alias: ['resting_heart_rate', 'fc_reposo'] },
  ritmo_medio: { label: 'Ritmo medio', unit: 'lpm', min: 20, max: 250, decimals: 0, group: 'corazon', agg: 'avg', alias: ['heart_rate', 'fc_media'] },
  variabilidad_ms: { label: 'Variabilidad del ritmo', unit: 'ms', min: 0, max: 400, decimals: 0, group: 'corazon', agg: 'avg', alias: ['variabilidad', 'hrv'] },
  oxigeno_pct: { label: 'Oxígeno en sangre', unit: '%', min: 50, max: 100, decimals: 0, group: 'corazon', agg: 'avg', alias: ['oxigeno', 'blood_oxygen'] },
  peso_kg: { label: 'Peso', unit: 'kg', min: 20, max: 400, decimals: 1, group: 'cuerpo', agg: 'avg', alias: ['peso', 'weight'] },
  grasa_pct: { label: 'Grasa corporal', unit: '%', min: 1, max: 80, decimals: 1, group: 'cuerpo', agg: 'avg', alias: ['grasa', 'body_fat'] },
  presion_sis: { label: 'Presión sistólica', unit: 'mmHg', min: 50, max: 300, decimals: 0, group: 'presion', agg: 'avg', alias: ['sistolica', 'systolic'] },
  presion_dia: { label: 'Presión diastólica', unit: 'mmHg', min: 30, max: 200, decimals: 0, group: 'presion', agg: 'avg', alias: ['diastolica', 'diastolic'] },
} as const satisfies Record<string, Metric>;
export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];
const ALIAS = new Map<string, MetricKey>(); for (const k of METRIC_KEYS) { ALIAS.set(k, k); for (const a of (METRICS[k] as Metric).alias ?? []) ALIAS.set(a, k); }

export type NoteKind = 'entrenamiento' | 'medicamento' | 'ciclo';
export type HealthNote = { kind: NoteKind; text: string };
export type Payload = { day: string; metrics: Partial<Record<MetricKey, number>>; notes: HealthNote[]; kinds: NoteKind[]; rejected: string[]; why: string[] };

const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const norm = (k: string) => k.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s-]+/g, '_');
/** Un numero como lo manda Atajos: puede venir como texto, con coma decimal o con la unidad pegada ("6,8 h"). */
export function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const m = /-?\d+(?:[.,]\d+)?/.exec(v.replace(/(\d)[.\u00a0 ](\d{3})(?!\d)/g, '$1$2')); // 12.345 pasos → 12345
  if (!m) return undefined; const n = Number(m[0].replace(',', '.')); return Number.isFinite(n) ? n : undefined;
}
/** Lo que llegue en un campo: un numero, un texto, varias muestras (lista o renglones: se suman o se promedian) o un diccionario con el valor dentro. */
function amount(v: unknown, agg: string): number | undefined {
  if (v && typeof v === 'object' && !Array.isArray(v)) { const o = v as Record<string, unknown>; for (const k of ['valor', 'value', 'Value', 'Valor', 'cantidad', 'quantity']) if (k in o) return amount(o[k], agg); return undefined; }
  const parts = Array.isArray(v) ? v : typeof v === 'string' && /\n/.test(v.trim()) ? v.trim().split(/\n+/) : undefined;
  if (!parts) return num(v);
  const ns = parts.slice(0, 2000).map((x) => amount(x, agg)).filter((x): x is number => x !== undefined);
  if (!ns.length) return undefined;
  const sum = ns.reduce((a, b) => a + b, 0); return agg === 'sum' ? sum : sum / ns.length;
}
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`));
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(/\n|;/) : v && typeof v === 'object' ? [v] : []);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Lee lo que envia el atajo. Forma: `{ dia?: 'AAAA-MM-DD', pasos: 8123, sueno_h: 6.8, …, entrenamientos: [...],
 * medicamentos: [...], ciclo: '…' }` (las medidas tambien pueden venir dentro de `datos`). Lo que no se reconoce o esta
 * fuera de rango se anota en `rejected` y no se guarda. `today` es el dia de hoy en la hora del negocio.
 */
export function parsePayload(body: unknown, today: string): Payload | undefined {
  if (!isObj(body)) return undefined;
  const src: Record<string, unknown> = { ...(isObj(body.datos) ? body.datos : {}), ...body };
  const day = isDay(src.dia) ? src.dia : isDay(src.day) ? src.day : today;
  // Solo hoy o hasta 7 dias atras (un atajo que corre en la mañana manda el sueño y el dia anterior). Nunca el futuro.
  const diff = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000);
  if (diff < 0 || diff > 7) return undefined;
  const out: Payload = { day, metrics: {}, notes: [], kinds: [], rejected: [], why: [] };
  const bad = (rawKey: string, why: string) => { if (out.rejected.length < 20) { out.rejected.push(clean(rawKey, 30)); out.why.push(`${clean(rawKey, 30)}: ${why}`); } };
  for (const [rawKey, v] of Object.entries(src)) {
    const k = norm(rawKey);
    if (['dia', 'day', 'datos', 'entrenamientos', 'entrenamiento', 'medicamentos', 'medicamento', 'ciclo'].includes(k)) continue;
    const key = ALIAS.get(k); if (!key) { bad(rawKey, 'ese nombre no existe; mira la lista en docs/salud.md'); continue; }
    if (v === '' || v === null || v === undefined) continue; // el atajo no encontro muestras: no es un cero
    const m = METRICS[key] as Metric, n = amount(v, m.agg === 'sum' || key === 'sueno_h' ? 'sum' : 'avg'); // varias muestras: lo que se acumula se suma (el sueño llega por tramos)
    if (n === undefined) { bad(rawKey, `no llegó un número (llegó ${Array.isArray(v) ? 'una lista sin números' : typeof v === 'object' ? 'un diccionario' : 'un texto sin cifras'}); pásalo por «Calcular estadísticas»`); continue; }
    if (n === 0 && m.min > 0) { bad(rawKey, 'llegó en cero: el atajo no encontró muestras de ese dato'); continue; }
    if (n < m.min || n > m.max) { bad(rawKey, `fuera de rango (se espera entre ${m.min} y ${m.max} ${m.unit}); revisa la unidad`); continue; }
    out.metrics[key] = Math.round(n * 10 ** m.decimals) / 10 ** m.decimals;
  }
  const notes = (kind: NoteKind, v: unknown, text: (x: unknown) => string) => {
    if (v === undefined) return; out.kinds.push(kind);
    for (const x of list(v).slice(0, 12)) { const t = clean(text(x), 140); if (t) out.notes.push({ kind, text: t }); }
  };
  notes('entrenamiento', src.entrenamientos ?? src.entrenamiento, (x) => { if (!isObj(x)) return String(x ?? ''); const min = num(x.min ?? x.minutos ?? x.duracion), kcal = num(x.kcal ?? x.energia), km = num(x.km ?? x.distancia); return [clean(x.tipo ?? x.nombre ?? 'Entrenamiento', 50), min ? `${Math.round(min)} min` : '', kcal ? `${Math.round(kcal)} kcal` : '', km ? `${Math.round(km * 10) / 10} km` : ''].filter(Boolean).join(' · '); });
  notes('medicamento', src.medicamentos ?? src.medicamento, (x) => { if (!isObj(x)) return String(x ?? ''); const st = x.tomado === true || /^(si|sí|true|tomad[oa]|taken)$/i.test(String(x.tomado ?? x.estado ?? '')) ? 'tomado' : x.tomado === false || /^(no|false|omitid[oa]|skipped)$/i.test(String(x.tomado ?? x.estado ?? '')) ? 'sin tomar' : clean(x.estado, 20); return [clean(x.nombre ?? x.medicamento, 60), clean(x.dosis, 30), st, clean(x.hora, 10)].filter(Boolean).join(' · '); });
  notes('ciclo', src.ciclo, (x) => (isObj(x) ? [x.flujo ? `flujo ${clean(x.flujo, 20)}` : '', clean(x.sintomas ?? x.notas, 100)].filter(Boolean).join(' · ') : String(x ?? '')));
  return Object.keys(out.metrics).length || out.kinds.length ? out : undefined;
}

/** Metas diarias de los anillos (configurables). */
export type Goals = { pasos: number; ejercicio_min: number; energia_kcal: number; sueno_h: number };
export type DayData = { day: string; metrics: Partial<Record<MetricKey, number>>; notes: HealthNote[] };

export const fmt = (key: MetricKey, v: number) => { const m = METRICS[key] as Metric; return `${v.toLocaleString('es-CO', { maximumFractionDigits: m.decimals })} ${m.unit}`; };
const hours = (h: number) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return mm ? `${hh} h ${mm} min` : `${hh} h`; };
/** Promedio de una medida en los dias que la traen (sin contar `skip`). */
export function average(days: DayData[], key: MetricKey, skip?: string): number | undefined {
  const vals = days.filter((d) => d.day !== skip && typeof d.metrics[key] === 'number').map((d) => d.metrics[key] as number);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : undefined;
}

export type Focus = 'hoy' | 'semana' | 'mes' | 'sueno' | 'actividad' | 'corazon' | 'peso' | 'presion' | 'medicamentos' | 'ciclo';
export const FOCUS: Focus[] = ['hoy', 'semana', 'mes', 'sueno', 'actividad', 'corazon', 'peso', 'presion', 'medicamentos', 'ciclo'];
const GROUP_OF: Partial<Record<Focus, Metric['group'][]>> = { sueno: ['sueno'], actividad: ['actividad'], corazon: ['corazon'], peso: ['cuerpo'], presion: ['presion'] };

/** El resumen en texto para el modelo: cifras de hoy (o del ultimo dia con datos), comparadas con el promedio propio. */
export function describe(days: DayData[], today: string, focus: Focus, goals: Goals): string {
  if (!days.length) return 'Todavía no ha llegado ningún dato de salud desde el iPhone de Javier.';
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day)), last = sorted.at(-1)!, span = focus === 'mes' ? 30 : 7;
  const window = sorted.slice(-span), groups = GROUP_OF[focus], lines: string[] = [];
  const when = last.day === today ? 'hoy' : `el ${last.day.slice(8, 10)}/${last.day.slice(5, 7)} (último día con datos; de hoy no ha llegado nada)`;
  const show = METRIC_KEYS.filter((k) => !groups || groups.includes((METRICS[k] as Metric).group));
  if (focus !== 'medicamentos' && focus !== 'ciclo') {
    const day = show.filter((k) => typeof last.metrics[k] === 'number').map((k) => { const v = last.metrics[k] as number, avg = average(window, k, last.day);
      const cmp = avg !== undefined && window.length > 2 ? `, promedio de ${span} días ${k === 'sueno_h' ? hours(avg) : fmt(k, avg)}` : ''; return `${(METRICS[k] as Metric).label}: ${k === 'sueno_h' ? hours(v) : fmt(k, v)}${cmp}`; });
    if (day.length) lines.push(`Datos de ${when}: ${day.join('; ')}.`);
    if (focus === 'semana' || focus === 'mes') {
      const tot = show.filter((k) => window.some((d) => typeof d.metrics[k] === 'number')).map((k) => { const m = METRICS[k] as Metric, vals = window.map((d) => d.metrics[k]).filter((x): x is number => typeof x === 'number'), sum = vals.reduce((a, b) => a + b, 0);
        return m.agg === 'sum' ? `${m.label}: ${fmt(k, sum)} en ${vals.length} días` : `${m.label}: promedio ${k === 'sueno_h' ? hours(sum / vals.length) : fmt(k, sum / vals.length)}`; });
      if (tot.length) lines.push(`Últimos ${span} días (${window.length} con datos): ${tot.join('; ')}.`);
    }
    if (!groups || groups.includes('actividad')) { const g: string[] = []; if (typeof last.metrics.pasos === 'number') g.push(`pasos ${Math.round((last.metrics.pasos / goals.pasos) * 100)} % de la meta de ${goals.pasos}`); if (typeof last.metrics.ejercicio_min === 'number') g.push(`ejercicio ${Math.round((last.metrics.ejercicio_min / goals.ejercicio_min) * 100)} % de ${goals.ejercicio_min} min`); if (g.length) lines.push(`Metas: ${g.join('; ')}.`); }
  }
  for (const kind of ['entrenamiento', 'medicamento', 'ciclo'] as NoteKind[]) {
    if ((focus === 'medicamentos' && kind !== 'medicamento') || (focus === 'ciclo' && kind !== 'ciclo') || (groups && !(kind === 'entrenamiento' && groups.includes('actividad')))) continue;
    const src = focus === 'ciclo' ? window.flatMap((d) => d.notes.filter((n) => n.kind === kind).map((n) => `${d.day.slice(8, 10)}/${d.day.slice(5, 7)}: ${n.text}`)) : last.notes.filter((n) => n.kind === kind).map((n) => n.text);
    if (src.length) lines.push(`${kind === 'entrenamiento' ? 'Entrenamientos' : kind === 'medicamento' ? 'Medicamentos' : 'Ciclo'} (${focus === 'ciclo' ? `últimos ${span} días` : when}): ${src.slice(0, 12).join(' | ')}.`);
    else if (focus === 'medicamentos' || focus === 'ciclo') lines.push(`No hay registros de ${kind === 'ciclo' ? 'ciclo' : 'medicamentos'} en lo que ha llegado.`);
  }
  return lines.length ? lines.join('\n') : 'No hay datos de eso en lo que ha llegado desde el iPhone.';
}

/** El panel de la pagina: anillos del dia, cifras, la semana en barras y las notas. Solo cifras y textos ya limpios. */
export function buildPanel(days: DayData[], today: string, focus: Focus, goals: Goals): Record<string, unknown> | undefined {
  if (!days.length) return undefined;
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day)), last = sorted.at(-1)!, week = sorted.slice(-7), m = last.metrics;
  const ring = (key: 'pasos' | 'ejercicio_min' | 'energia_kcal', goal: number, label: string) => (typeof m[key] === 'number' ? [{ key, label, value: m[key], goal, pct: Math.max(0, Math.min(100, Math.round(((m[key] as number) / goal) * 100))), text: fmt(key, m[key] as number) }] : []);
  const rings = [...ring('pasos', goals.pasos, 'Pasos'), ...ring('ejercicio_min', goals.ejercicio_min, 'Ejercicio'), ...ring('energia_kcal', goals.energia_kcal, 'Energía')];
  const stat = (key: MetricKey, text?: string) => { if (typeof m[key] !== 'number') return []; const avg = average(week, key, last.day), v = m[key] as number;
    return [{ key, label: (METRICS[key] as Metric).label, value: text ?? fmt(key, v), hint: avg !== undefined && week.length > 2 ? `prom. ${key === 'sueno_h' ? hours(avg) : fmt(key, avg)}` : '', trend: avg === undefined ? '' : v > avg * 1.03 ? 'sube' : v < avg * 0.97 ? 'baja' : 'igual' }]; };
  const bp = typeof m.presion_sis === 'number' && typeof m.presion_dia === 'number' ? [{ key: 'presion', label: 'Presión', value: `${m.presion_sis}/${m.presion_dia} mmHg`, hint: '', trend: '' }] : [];
  const stats = [...stat('sueno_h', typeof m.sueno_h === 'number' ? hours(m.sueno_h) : undefined), ...stat('ritmo_reposo'), ...stat('variabilidad_ms'), ...stat('oxigeno_pct'), ...stat('peso_kg'), ...stat('grasa_pct'), ...bp, ...stat('distancia_km'), ...stat('de_pie_h')];
  const barKey: MetricKey = focus === 'sueno' ? 'sueno_h' : focus === 'peso' ? 'peso_kg' : focus === 'corazon' ? 'ritmo_reposo' : focus === 'presion' ? 'presion_sis' : 'pasos';
  const bars = week.filter((d) => typeof d.metrics[barKey] === 'number').map((d) => ({ day: d.day, label: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][new Date(`${d.day}T12:00:00Z`).getUTCDay()], value: d.metrics[barKey] as number }));
  const notes = last.notes.slice(0, 8).map((n) => ({ kind: n.kind, text: n.text }));
  if (!rings.length && !stats.length && !notes.length) return undefined;
  return { kind: 'salud', title: 'Salud', day: last.day, stale: last.day !== today, focus, rings, stats: stats.slice(0, 8), bars: bars.length > 1 ? { label: (METRICS[barKey] as Metric).label, unit: (METRICS[barKey] as Metric).unit, items: bars, goal: barKey === 'pasos' ? goals.pasos : barKey === 'sueno_h' ? goals.sueno_h : undefined } : undefined, notes };
}
