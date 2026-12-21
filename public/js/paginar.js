// Paginación del panel del dueño (2026-12-21, pedido por Javier): las listas largas se parten en páginas en el navegador.
// No cambia lo que dibuja cada sección ni lo que trae el servidor: mira las listas de <main> y, si una pasa del tamaño
// de página, oculta el resto y pone debajo «Anterior · 1–10 de 37 · Siguiente». Si la sección vuelve a dibujar la lista
// (un filtro, una búsqueda, un cambio), empieza otra vez en la primera página. Sin dependencias.
(() => {
  const SIZE = { list: 10, grid: 12, table: 15 };
  const state = new WeakMap(); // lista → { page, first, n, pager }
  const kindOf = (t) => (t.tagName === 'TABLE' ? 'table' : t.classList.contains('image-grid') ? 'grid' : 'list');
  const itemsOf = (t) => {
    if (t.tagName === 'TABLE') return [...t.rows].filter((r) => !r.querySelector('th') && !r.hidden);
    return [...t.children].filter((c) => !c.hidden && !c.classList.contains('pager'));
  };
  const targets = (main) => [...main.querySelectorAll('ul.list, .image-grid, table')].filter((t) => {
    if (t.closest('.pager') || (t.tagName === 'UL' && t.parentElement?.closest('ul.list'))) return false; // las listas anidadas (dentro de una fila) no se paginan
    if (t.tagName === 'UL' && [...t.children].some((c) => c.tagName !== 'LI')) return false; // listas con títulos intercalados (memoria, agentes): se dejan enteras
    return true;
  });
  const button = (text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'small'; b.textContent = text; b.addEventListener('click', fn); return b; };
  function apply(t) {
    const kind = kindOf(t), size = Number(t.dataset.page) || SIZE[kind], items = itemsOf(t);
    let st = state.get(t); if (!st) { st = { page: 0, first: null, n: -1, pager: null }; state.set(t, st); }
    if (st.first !== items[0] || st.n !== items.length) { st.page = 0; st.first = items[0]; st.n = items.length; } // la sección dibujó otra cosa
    const pages = Math.ceil(items.length / size);
    if (pages <= 1) { for (const i of items) i.classList.remove('pg-off'); st.pager?.remove(); st.pager = null; return; }
    st.page = Math.min(Math.max(0, st.page), pages - 1);
    const from = st.page * size, to = Math.min(items.length, from + size);
    items.forEach((it, i) => it.classList.toggle('pg-off', i < from || i >= to));
    if (!st.pager || !st.pager.isConnected) {
      const p = document.createElement('nav'); p.className = 'pager'; p.setAttribute('aria-label', 'Páginas de la lista');
      const info = document.createElement('span'); info.className = 'pager-info'; info.setAttribute('aria-live', 'polite');
      const go = (d) => { const s = state.get(t); s.page += d; apply(t); const top = (kind === 'table' ? t.closest('.scroll') || t : t).getBoundingClientRect().top; if (top < 0) scrollBy({ top: top - 80 }); };
      p.append(button('‹ Anterior', () => go(-1)), info, button('Siguiente ›', () => go(1)));
      const anchor = kind === 'table' ? t.closest('.scroll') || t.parentElement?.closest('[style*="overflow"]') || t : t;
      anchor.after(p); st.pager = p;
    }
    const [prev, info, next] = st.pager.children;
    prev.disabled = st.page === 0; next.disabled = st.page >= pages - 1;
    info.textContent = `${from + 1}–${to} de ${items.length}`;
  }
  function start() {
    const main = document.querySelector('main'); if (!main) return;
    let queued = false;
    const scan = () => { queued = false; obs.disconnect(); try { for (const t of targets(main)) apply(t); } finally { obs.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] }); } };
    const obs = new MutationObserver((muts) => {
      if (queued || muts.every((m) => m.target instanceof Element && m.target.closest('.pager'))) return;
      queued = true; requestAnimationFrame(scan);
    });
    scan();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
