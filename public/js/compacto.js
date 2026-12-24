// Modo compacto de la app instalada: con la ventana pequeña (para dejarla en una esquina) solo quedan la cara, el estado y
// los subtítulos. Los paneles no caben: si llega uno, sale un aviso corto de que hay que agrandar la ventana.
// Solo con ratón o trackpad: un teléfono, aunque sea angosto, conserva la página completa. `?compacto=1` lo fuerza.
const QUERY = '(pointer: fine) and (max-width: 520px) and (max-height: 620px)';
const PANELS = { card: 'una tarjeta', gallery: 'las imágenes', tesla: 'el Tesla', news: 'las noticias', markets: 'los mercados', panel: 'el panel', music: 'la música' };

// Modo flotante (solo dentro de la app de Mac): la ventana no tiene marco ni fondo y queda solo la cabeza con una burbuja
// de estado y subtítulos. La app pone la clase `flotante` en <html> antes de cargar y avisa los cambios con
// `window.__javiFlotante(sí|no)`. `?flotante=1` lo fuerza para probar en un navegador. Es solo aspecto: no da permisos.
export function createCompact({ force = false, floating = false, seconds = 7 } = {}) {
  const mq = matchMedia(QUERY), body = document.body, html = document.documentElement;
  if (floating) html.classList.add('flotante');
  const flot = () => html.classList.contains('flotante');
  const hint = Object.assign(document.createElement('p'), { id: 'compact-hint', className: 'compact-hint', hidden: true });
  hint.setAttribute('role', 'status'); body.append(hint);
  let on = false, timer;
  const say = (what) => { hint.textContent = flot() ? `Pásame a «Grande» (⌘2) para ver ${what}.` : `Agranda la ventana para ver ${what}.`; hint.hidden = false; clearTimeout(timer); timer = setTimeout(() => { hint.hidden = true; }, seconds * 1000); };
  const apply = () => {
    on = force || flot() || mq.matches; body.classList.toggle('compact', on);
    if (!on) { hint.hidden = true; clearTimeout(timer); }
  };
  mq.addEventListener('change', apply); apply();
  window.__javiFlotante = (v) => { html.classList.toggle('flotante', !!v); apply(); window.dispatchEvent(new Event('resize')); };
  // Sin barra de título, la ventana se mueve arrastrando el avatar: la página le pasa a la app cuánto se movió el puntero.
  const app = window.webkit?.messageHandlers?.javi;
  if (app) {
    let from = null, moved = false;
    addEventListener('pointerdown', (e) => { if (!flot() || e.button !== 0 || e.target.closest?.('button, input, textarea, select, a')) return; from = { x: e.screenX, y: e.screenY }; moved = false; }, true);
    addEventListener('pointermove', (e) => {
      if (!from) return; const dx = e.screenX - from.x, dy = e.screenY - from.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true; from = { x: e.screenX, y: e.screenY }; app.postMessage({ tipo: 'mover', dx, dy });
    }, true);
    const end = () => { from = null; };
    addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);
    addEventListener('click', (e) => { if (moved) { moved = false; e.stopPropagation(); e.preventDefault(); } }, true); // soltar tras arrastrar no es un toque
    // Clics que atraviesan: la página le dice a la app dónde hay algo que tocar (la cabeza, las burbujas, la tarjeta, el
    // botón); fuera de esas zonas la app deja pasar el ratón a lo que haya detrás. Solo viajan rectángulos, nunca contenido.
    const ZONAS = ['status', 'subtitles', 'mini', 'mini-note', 'btn-start', 'compact-hint'];
    let prev = '';
    setInterval(() => {
      if (!flot()) { prev = ''; return; }
      const r = [], st = document.getElementById('stage')?.getBoundingClientRect();
      if (st && st.width > 20) r.push([st.left + st.width * 0.1, st.top + st.height * 0.03, st.width * 0.8, st.height * 0.94]); // la cabeza no llena todo el lienzo
      for (const id of ZONAS) {
        const el = document.getElementById(id); if (!el || el.hidden) continue;
        const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
        const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) continue;
        r.push([b.left - 4, b.top - 4, b.width + 8, b.height + 8]);
      }
      const zonas = r.slice(0, 12).map((x) => x.map(Math.round)), key = zonas.join(';');
      if (key !== prev) { prev = key; app.postMessage({ tipo: 'zonas', r: zonas }); }
    }, 400);
  }
  // Un panel que se abre mientras la ventana está pequeña: se avisa, no se muestra.
  const seen = new MutationObserver((list) => { if (!on) return; for (const m of list) { const el = m.target; if (!el.hidden && PANELS[el.id]) say(PANELS[el.id]); } });
  for (const id of Object.keys(PANELS)) { const el = document.getElementById(id); if (el) seen.observe(el, { attributes: true, attributeFilter: ['hidden'] }); }
  return { get on() { return on; }, get floating() { return flot(); } };
}
