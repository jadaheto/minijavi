// Avatar flotante de la app de Mac: tarjeta pequeña al lado de la cabeza y aviso corto.
// La tarjeta trae el mismo resumen que recibe la placa de bolsillo (título, cifra, anillo, renglones); la arma el
// servidor. La página le pide a la app que ensanche la ventana y la app responde de qué lado quedó. Todo con textContent.
const ANCHO = 240;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = String(text); return e; };

export function createMini() {
  const html = document.documentElement, app = window.webkit?.messageHandlers?.javi;
  const box = el('aside', 'mini'); box.id = 'mini'; box.hidden = true; box.setAttribute('role', 'status');
  const note = el('p', 'mini-note'); note.id = 'mini-note'; note.hidden = true; note.setAttribute('role', 'status');
  document.body.append(box, note);
  let tiles = [], at = 0, hideT, turnT, noteT;
  const on = () => html.classList.contains('flotante');
  const side = (s) => { html.classList.toggle('tarjeta-izq', s === 'izq'); html.classList.toggle('tarjeta-der', s === 'der'); window.dispatchEvent(new Event('resize')); };
  window.__javiTarjeta = (s) => side(s === 'der' ? 'der' : s === 'izq' ? 'izq' : '');
  const draw = () => {
    const t = tiles[at] ?? {}; box.replaceChildren(); box.dataset.tone = ['ok', 'warn', 'bad', 'info'].includes(t.tone) ? t.tone : 'info';
    box.append(el('h2', 'mini-title', t.title ?? ''));
    if (t.kind === 'list') { const ul = el('ul', 'mini-list'); for (const l of (t.lines ?? []).slice(0, 3)) ul.append(el('li', '', l)); box.append(ul); }
    else {
      const big = el('p', 'mini-big', t.big ?? ''); if (t.unit) big.append(el('span', 'mini-unit', t.unit)); box.append(big);
      if (Number.isFinite(t.ring)) { const bar = el('div', 'mini-bar'), fill = el('i'); fill.style.width = `${Math.max(0, Math.min(100, t.ring))}%`; bar.append(fill); box.append(bar); }
      for (const l of (t.lines ?? []).slice(0, 3)) box.append(el('p', 'mini-line', l));
    }
    if (tiles.length > 1) { const dots = el('div', 'mini-dots'); tiles.forEach((_, i) => dots.append(el('i', i === at ? 'on' : ''))); box.append(dots); }
  };
  const hide = () => {
    clearTimeout(hideT); clearInterval(turnT); if (box.hidden) return;
    box.hidden = true; tiles = [];
    if (app) try { app.postMessage({ tipo: 'tarjeta', on: false }); } catch { /* sin app */ } else side('');
  };
  box.addEventListener('click', hide);
  return {
    get open() { return !box.hidden; },
    /** Sin tarjeta ni aviso a la vista (la app de Mac no cierra la conversación mientras haya algo que leer). */
    get quiet() { return box.hidden && note.hidden; },
    /** Tarjetas que mandó el servidor junto con un panel. Solo se dibujan con el avatar flotando. */
    show(list, seconds = 20) {
      if (!on() || !Array.isArray(list) || !list.length) return false;
      tiles = list.slice(0, 4); at = 0; draw(); box.hidden = false;
      const hint = document.getElementById('compact-hint'); if (hint) hint.hidden = true; // ya no hace falta «pásame a Grande»
      if (app) try { app.postMessage({ tipo: 'tarjeta', on: true, ancho: ANCHO }); } catch { side('izq'); } else side('izq');
      clearTimeout(hideT); hideT = setTimeout(hide, Math.max(5, Math.min(120, Number(seconds) || 20)) * 1000 + (tiles.length - 1) * 4500);
      clearInterval(turnT); if (tiles.length > 1) turnT = setInterval(() => { at = (at + 1) % tiles.length; draw(); }, 4500);
      return true;
    },
    hide,
    /** Un aviso que acaba de llegar: una burbuja corta bajo la cabeza. */
    notice(text, seconds = 12, bell = false) {
      note.textContent = `${bell ? '🔔 ' : ''}${String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 110)}`; note.hidden = false;
      clearTimeout(noteT); noteT = setTimeout(() => { note.hidden = true; }, seconds * 1000);
    },
  };
}
