/**
 * Los límites del fusible viven en dos archivos del volumen (DATA_DIR/cripto):
 *  - limits.json: lo que Javier quiere. AFLOJAR un número solo se hace editándolo a mano.
 *  - limits.today.json: copia de lo que valía al empezar el día. Hasta la medianoche se usa, número por número, el más
 *    estricto de los dos: un límite aflojado hoy cuenta desde las 00:00 de mañana.
 * ENDURECER (por voz o chat) escribe en los dos y aplica al instante. Si algo no se puede leer, no hay límites: el
 * fusible bloquea toda posición nueva. Las salidas nunca pasan por aquí.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isStricter, LIMIT_KEYS, Limits, LimitKey, parseLimitsFile, stricter } from './fuse';

export const DEFAULT_STRATEGY = 'base';
export const defaultLimits = (zona: string): Limits => ({ bank_usd: 1000, ticket_pct: 10, max_abiertas: 2, stop_diario_pct: 10, stop_semanal_pct: 20, perdidas_seguidas: 4, tope_costos_pct: 8, tope_pool_pct: 1, horario: '00:00-23:59', zona });

export interface LimitsState {
  ok: boolean; error?: string; day: string;
  /** Lo que rige ahora, por estrategia. */
  effective: Record<string, Limits>;
  /** Lo que dice limits.json (puede ser más flojo que lo que rige: cuenta desde mañana). */
  file: Record<string, Limits>;
  /** Campos que hoy siguen más estrictos que el archivo: «estrategia.campo: rige → archivo». */
  pending: string[];
}

export interface LimitsMemo { get(): Promise<string>; set(day: string): Promise<void> }

export class LimitsStore {
  private readonly dir: string; private lastError = '';
  private readonly zone: string;
  constructor(dataDir: string, zone: string, private readonly memo: LimitsMemo) { this.dir = join(dataDir || 'data', 'cripto'); this.zone = zone || 'America/Bogota'; }
  get file() { return join(this.dir, 'limits.json'); }
  get todayFile() { return join(this.dir, 'limits.today.json'); }
  /** El último motivo por el que no hubo límites (para avisar una sola vez por motivo). */
  get error() { return this.lastError; }

  private day(now: Date) { return new Intl.DateTimeFormat('en-CA', { timeZone: this.zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); }
  private write(path: string, value: unknown) { mkdirSync(this.dir, { recursive: true }); const tmp = `${path}.tmp`; writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 }); renameSync(tmp, path); }
  private bad(day: string, error: string): LimitsState { this.lastError = error; return { ok: false, error, day, effective: {}, file: {}, pending: [] }; }

  /** La primera vez deja limits.json con los valores de partida. Después, si falta, NO se vuelve a crear: es un fallo. */
  async init(): Promise<void> {
    if (existsSync(this.file) || (await this.memo.get().catch(() => 'x'))) return;
    this.write(this.file, { [DEFAULT_STRATEGY]: defaultLimits(this.zone) });
  }

  async load(now = new Date()): Promise<LimitsState> {
    const day = this.day(now);
    let text: string; try { text = readFileSync(this.file, 'utf8'); } catch { return this.bad(day, 'no se pudo leer limits.json'); }
    const file = parseLimitsFile(text); if (!file) return this.bad(day, 'limits.json está mal escrito o le falta un número');
    let today: Record<string, Limits> | undefined, todayDay = '';
    if (existsSync(this.todayFile)) {
      try { const raw = JSON.parse(readFileSync(this.todayFile, 'utf8')) as { day?: unknown; limits?: unknown }; todayDay = typeof raw.day === 'string' ? raw.day : ''; today = parseLimitsFile(JSON.stringify(raw.limits ?? null)); } catch { /* abajo */ }
      if (!today || !todayDay) return this.bad(day, 'limits.today.json está dañado: no hay posiciones nuevas hasta mañana');
    } else if ((await this.memo.get().catch(() => day)) === day) return this.bad(day, 'falta limits.today.json: no hay posiciones nuevas hasta mañana');
    if (!today || todayDay !== day) { // día nuevo: lo que diga el archivo empieza a regir
      try { this.write(this.todayFile, { day, limits: file }); await this.memo.set(day); } catch { return this.bad(day, 'no se pudo escribir limits.today.json'); }
      today = file;
    }
    const effective: Record<string, Limits> = {}, pending: string[] = [];
    for (const [name, f] of Object.entries(file)) {
      const t = today[name]; if (!t) { pending.push(`${name}: estrategia nueva, cuenta desde mañana`); continue; }
      const e = stricter(f, t); effective[name] = e;
      for (const k of [...LIMIT_KEYS, 'horario' as const]) if (e[k] !== f[k]) pending.push(`${name}.${k}: hoy ${e[k]} → mañana ${f[k]}`);
    }
    this.lastError = '';
    return { ok: true, day, effective, file, pending };
  }

  /** Endurecer: solo si el valor nuevo es más estricto que el que rige. Queda en los dos archivos y aplica ya. */
  async tighten(strategy: string, key: LimitKey | 'horario', value: number | string, now = new Date()): Promise<{ ok: true; from: number | string; to: number | string } | { ok: false; error: string }> {
    const st = await this.load(now); if (!st.ok) return { ok: false, error: st.error ?? 'no hay límites' };
    const cur = st.effective[strategy]; if (!cur) return { ok: false, error: `no hay una estrategia «${strategy}» con límites vigentes` };
    if (key !== 'horario' && !(LIMIT_KEYS as readonly string[]).includes(key)) return { ok: false, error: 'ese límite no existe' };
    if (value === cur[key]) return { ok: false, error: `ya está en ${cur[key]}` };
    if (!isStricter(key, cur, value)) return { ok: false, error: `eso sería aflojar (hoy rige ${cur[key]}). Aflojar solo se hace editando limits.json a mano, y cuenta desde mañana` };
    try {
      const today = JSON.parse(readFileSync(this.todayFile, 'utf8')) as { day: string; limits: Record<string, Limits> };
      const file = { ...st.file, [strategy]: { ...st.file[strategy], [key]: value } }, next = { ...today.limits, [strategy]: { ...cur, [key]: value } };
      if (!parseLimitsFile(JSON.stringify(file)) || !parseLimitsFile(JSON.stringify(next))) return { ok: false, error: 'ese valor no es válido' };
      this.write(this.todayFile, { day: today.day, limits: next }); this.write(this.file, file);
    } catch { return { ok: false, error: 'no se pudieron escribir los archivos de límites' }; }
    return { ok: true, from: cur[key], to: value };
  }
}
