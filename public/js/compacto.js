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
  }
  // Un panel que se abre mientras la ventana está pequeña: se avisa, no se muestra.
  const seen = new MutationObserver((list) => { if (!on) return; for (const m of list) { const el = m.target; if (!el.hidden && PANELS[el.id]) say(PANELS[el.id]); } });
  for (const id of Object.keys(PANELS)) { const el = document.getElementById(id); if (el) seen.observe(el, { attributes: true, attributeFilter: ['hidden'] }); }
  return { get on() { return on; }, get floating() { return flot(); } };
}
