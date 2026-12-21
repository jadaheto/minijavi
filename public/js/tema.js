// Tema del panel: sigue el del dispositivo; el botón «Tema» lo fija en claro u oscuro (queda guardado en este navegador).
// Va en <head>, antes de pintar, para que no parpadee. Sin dependencias.
(() => {
  const KEY = 'panel-tema', root = document.documentElement, NAMES = { auto: 'Automático', light: 'Claro', dark: 'Oscuro' }, ORDER = ['auto', 'light', 'dark'];
  const read = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; } catch { return 'auto'; } };
  const apply = (v) => { if (v === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', v); };
  apply(read());
  const paint = () => { const v = read(); for (const b of document.querySelectorAll('[data-theme-btn]')) { b.textContent = `Tema: ${NAMES[v]}`; b.setAttribute('aria-label', `Tema del panel: ${NAMES[v]}. Toca para cambiar.`); } };
  document.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('[data-theme-btn]') : null; if (!b) return;
    const next = ORDER[(ORDER.indexOf(read()) + 1) % ORDER.length];
    try { if (next === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, next); } catch { /* sin almacenamiento: vale solo para esta visita */ }
    apply(next); paint(); document.dispatchEvent(new CustomEvent('tema', { detail: next }));
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint); else paint();
})();
