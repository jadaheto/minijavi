import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Portada para visitantes (2026-12-30). La página es estática, pero la vista previa al compartir el enlace (WhatsApp,
 * redes) exige direcciones ABSOLUTAS de la imagen y de la página, que dependen de dónde esté desplegada. Por eso la
 * portada se sirve con esas etiquetas puestas al vuelo. Solo en el avatar de Javier: en modo negocio y en las demos la
 * página va tal cual, sin nada de Javier.
 */
export const HOME_TITLE = 'Javi · el avatar con IA de Javier Hermosilla';
export const HOME_DESC = 'Habla con Javi, la versión con inteligencia artificial de Javier Hermosilla. Te muestra cómo un asistente con IA atendería a tus clientes por WhatsApp o por voz, con tu propio negocio.';
export const HOME_IMAGE = '/img/app/icono-1024.png';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** La dirección pública: la configurada o, si no, la de la petición (solo si tiene forma de host). */
export function baseUrl(publicUrl: string, proto: string, host: string): string {
  if (/^https?:\/\/[^\s"<>]+$/.test(publicUrl)) return publicUrl.replace(/\/+$/, '');
  const h = /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host) ? host : '';
  return h ? `${proto === 'https' ? 'https' : 'http'}://${h}` : '';
}

/** Las etiquetas de la vista previa. Sin dirección pública no se ponen las que la necesitan. */
export function homeTags(base: string): string {
  const tags = [`<meta name="description" content="${esc(HOME_DESC)}">`, '<meta property="og:type" content="website">', '<meta property="og:locale" content="es_CO">',
    `<meta property="og:title" content="${esc(HOME_TITLE)}">`, `<meta property="og:description" content="${esc(HOME_DESC)}">`, '<meta name="twitter:card" content="summary">'];
  if (base) tags.push(`<meta property="og:url" content="${esc(base)}/">`, `<meta property="og:image" content="${esc(base + HOME_IMAGE)}">`, '<meta property="og:image:width" content="1024">', '<meta property="og:image:height" content="1024">', `<link rel="canonical" href="${esc(base)}/">`);
  return tags.join('\n  ');
}

/** La portada con su título y sus etiquetas. Si la página no trae el título esperado, vuelve tal cual. */
export function homeHtml(index: string, base: string): string {
  return index.replace('<title>Avatar de Javier</title>', `<title>${esc(HOME_TITLE)}</title>\n  ${homeTags(base)}`);
}

let cached: { at: number; html: string } | null = null;
/** Middleware de express para `/` e `/index.html`. Si algo falla, deja pasar (la página estática de siempre). */
export function homeMiddleware(opts: { publicDir: string; publicUrl: string; skip: () => boolean }) {
  return (req: any, res: any, next: any) => {
    try {
      if (req.method !== 'GET' || (req.path !== '/' && req.path !== '/index.html') || opts.skip()) return next();
      if (!cached || Date.now() - cached.at > 60_000) { const f = join(opts.publicDir, 'index.html'); if (!existsSync(f)) return next(); cached = { at: Date.now(), html: readFileSync(f, 'utf8') }; }
      const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'http').split(',')[0].trim();
      const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim();
      res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-cache');
      res.send(homeHtml(cached.html, baseUrl(opts.publicUrl, proto, host)));
    } catch { next(); }
  };
}
