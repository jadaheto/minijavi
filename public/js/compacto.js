// Modo compacto de la app instalada: con la ventana pequeña (para dejarla en una esquina) solo quedan la cara, el estado y
// los subtítulos. Los paneles no caben: si llega uno, sale un aviso corto de que hay que agrandar la ventana.
// Solo con ratón o trackpad: un teléfono, aunque sea angosto, conserva la página completa. `?compacto=1` lo fuerza.
const QUERY = '(pointer: fine) and (max-width: 520px) and (max-height: 620px)';
const PANELS = { card: 'una tarjeta', gallery: 'las imágenes', tesla: 'el Tesla', news: 'las noticias', markets: 'los mercados', panel: 'el panel', music: 'la música' };

export function createCompact({ force = false, seconds = 7 } = {}) {
  const mq = matchMedia(QUERY), body = document.body;
  const hint = Object.assign(document.createElement('p'), { id: 'compact-hint', className: 'compact-hint', hidden: true });
  hint.setAttribute('role', 'status'); body.append(hint);
  let on = false, timer;
  const say = (what) => { hint.textContent = `Agranda la ventana para ver ${what}.`; hint.hidden = false; clearTimeout(timer); timer = setTimeout(() => { hint.hidden = true; }, seconds * 1000); };
  const apply = () => {
    on = force || mq.matches; body.classList.toggle('compact', on);
    if (!on) { hint.hidden = true; clearTimeout(timer); }
  };
  mq.addEventListener('change', apply); apply();
  // Un panel que se abre mientras la ventana está pequeña: se avisa, no se muestra.
  const seen = new MutationObserver((list) => { if (!on) return; for (const m of list) { const el = m.target; if (!el.hidden && PANELS[el.id]) say(PANELS[el.id]); } });
  for (const id of Object.keys(PANELS)) { const el = document.getElementById(id); if (el) seen.observe(el, { attributes: true, attributeFilter: ['hidden'] }); }
  return { get on() { return on; } };
}
