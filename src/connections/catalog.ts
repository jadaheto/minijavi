import { readFileSync } from 'node:fs';

/**
 * Directorio de aplicaciones del panel (Conexiones). Es SOLO una lista de atajos: cada entrada llena la ventana de
 * «Conectar un servidor MCP» con la direccion y la forma de entrar que su proveedor documenta. No cambia ninguna regla:
 * la conexion se crea por el mismo camino, sus herramientas entran bloqueadas y solo corre la lectura confirmada.
 *
 * Clases: `mcp` (direccion fija), `instancia` (la direccion depende de la cuenta o del servidor de Javier: la escribe el),
 * `nativa` (ya la atiende una integracion propia del avatar: Google o Plane; la tarjeta solo muestra su estado).
 */
export type AppAuth = 'oauth' | 'bearer' | 'cabecera' | 'ninguna';
export type CatalogApp = {
  id: string; name: string; description: string; category: string; color: string;
  kind: 'mcp' | 'instancia' | 'nativa';
  url?: string; urlHint?: string; auth?: AppAuth; header?: string; scope?: string; /** La aplicacion exige un cliente propio (identificador y secreto). */ client?: boolean;
  native?: 'google' | 'plane'; part?: string;
  /** Herramientas de consulta que el proveedor documenta: se marcan como recomendadas (no se confirman solas). */
  reads?: string[];
  /** El servidor solo ofrece consulta (lo dice su documentacion): todas sus herramientas se recomiendan. */
  readsAll?: boolean;
  /** Lo que Javier debe saber o hacer antes de conectar (texto nuestro, corto). */
  note?: string;
  /** Pagina oficial donde se leyo la direccion. */
  source?: string;
};

const AUTH: AppAuth[] = ['oauth', 'bearer', 'cabecera', 'ninguna'];
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const https = (v: unknown) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : ''; } catch { return ''; } };

/** Valida una entrada; devuelve undefined si no sirve (una entrada mala no tumba el directorio). */
export function cleanApp(raw: unknown): CatalogApp | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? '').toLowerCase(), kind = String(r.kind ?? '');
  if (!/^[a-z0-9-]{2,40}$/.test(id) || !['mcp', 'instancia', 'nativa'].includes(kind)) return undefined;
  const name = text(r.name, 40), description = text(r.description, 140);
  if (!name || !description) return undefined;
  const color = /^#[0-9a-f]{6}$/i.test(String(r.color ?? '')) ? String(r.color) : '#5b6472';
  const app: CatalogApp = { id, name, description, category: text(r.category, 30) || 'Otras', color, kind: kind as CatalogApp['kind'] };
  if (r.note) app.note = text(r.note, 400);
  if (r.source) { const s = https(r.source); if (s) app.source = s; }
  if (kind === 'nativa') {
    if (r.native !== 'google' && r.native !== 'plane') return undefined;
    app.native = r.native; if (r.part) app.part = text(r.part, 20);
    return app;
  }
  const auth = String(r.auth ?? 'oauth') as AppAuth;
  if (!AUTH.includes(auth)) return undefined;
  app.auth = auth;
  if (auth === 'cabecera') app.header = /^[A-Za-z0-9-]{1,60}$/.test(String(r.header ?? '')) ? String(r.header) : 'X-API-Key';
  if (r.scope) app.scope = text(r.scope, 600);
  if (r.client === true && auth === 'oauth') app.client = true;
  if (Array.isArray(r.reads)) { const reads = [...new Set(r.reads.map((x) => String(x)).filter((x) => /^[A-Za-z0-9_.:-]{1,96}$/.test(x)))].slice(0, 60); if (reads.length) app.reads = reads; }
  if (r.readsAll === true) app.readsAll = true;
  if (kind === 'mcp') { const url = https(r.url); if (!url) return undefined; app.url = url; }
  else app.urlHint = text(r.urlHint, 120);
  return app;
}

export function parseCatalog(json: unknown): CatalogApp[] {
  const list = Array.isArray((json as { apps?: unknown })?.apps) ? (json as { apps: unknown[] }).apps : [];
  const seen = new Set<string>(), out: CatalogApp[] = [];
  for (const raw of list.slice(0, 200)) { const a = cleanApp(raw); if (a && !seen.has(a.id)) { seen.add(a.id); out.push(a); } }
  return out;
}

let cached: CatalogApp[] | undefined;
export function loadCatalog(file = process.env.CONEXIONES_CATALOGO || 'content/conexiones-catalogo.json'): CatalogApp[] {
  if (cached) return cached;
  try { cached = parseCatalog(JSON.parse(readFileSync(file, 'utf8'))); } catch { cached = []; }
  return cached;
}

export type AppState = 'conectada' | 'reconectar' | 'sin_autorizar' | 'falta_permiso' | 'sin_configurar' | 'disponible';
type Conn = { id: number; name: string; url: string; enabled?: boolean; auth_kind?: string; oauth?: string };

/** La conexion ya creada que corresponde a una aplicacion: mismo servidor, o (en las de instancia) mismo nombre. */
export function matchConnection(app: CatalogApp, conns: Conn[]): Conn | undefined {
  const host = (u?: string) => { try { return new URL(String(u)).host.toLowerCase(); } catch { return ''; } };
  const h = host(app.url), n = app.name.toLowerCase();
  return conns.find((c) => (h && host(c.url) === h) || c.name.trim().toLowerCase() === n);
}

export function appState(app: CatalogApp, conns: Conn[], native: { google?: { configured: boolean; connected: boolean; parts: string[] }; plane?: boolean }): { state: AppState; connection?: number } {
  if (app.kind === 'nativa') {
    if (app.native === 'plane') return { state: native.plane ? 'conectada' : 'sin_configurar' };
    const g = native.google;
    if (!g?.configured) return { state: 'sin_configurar' };
    if (!g.connected) return { state: 'disponible' };
    return { state: !app.part || g.parts.includes(app.part) ? 'conectada' : 'falta_permiso' };
  }
  const c = matchConnection(app, conns);
  if (!c) return { state: 'disponible' };
  if (c.auth_kind === 'oauth' && c.oauth && c.oauth !== 'conectada') return { state: c.oauth === 'reconectar' ? 'reconectar' : 'sin_autorizar', connection: c.id };
  return { state: 'conectada', connection: c.id };
}

/** ¿El catalogo recomienda esta herramienta como lectura para la conexion? Solo es una marca: confirmar lo hace Javier. */
export function recommended(app: CatalogApp | undefined, tool: string): boolean {
  if (!app || app.kind === 'nativa') return false;
  return app.readsAll === true || (app.reads ?? []).includes(tool);
}
/** La aplicacion del catalogo a la que pertenece una conexion. Por SERVIDOR; por nombre solo en las de instancia (sin direccion fija). */
export function appFor(conn: { name: string; url: string }, apps: CatalogApp[]): CatalogApp | undefined {
  const host = (u?: string) => { try { return new URL(String(u)).host.toLowerCase(); } catch { return ''; } };
  const h = host(conn.url), n = conn.name.trim().toLowerCase();
  return apps.find((a) => a.kind === 'mcp' && !!a.url && host(a.url) === h) ?? apps.find((a) => a.kind === 'instancia' && a.name.toLowerCase() === n);
}
