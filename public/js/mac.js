// Puente con la app de Mac (solo existe dentro de ella): la página le pasa a la app lo que el servidor pide hacer en el
// computador, y la app decide contra su propia lista (acciones fijas y los atajos que Javier marcó). La página no decide nada.
export function createMac() {
  const app = window.webkit?.messageHandlers?.javi;
  if (!app || !window.__javiMacAcciones) return null;
  const wait = new Map(); let n = 0, caps = null;
  window.__javiMacReply = (id, r) => { const f = wait.get(id); if (f) { wait.delete(id); f(r && typeof r === 'object' ? r : { ok: false, text: '' }); } };
  window.__javiMacCaps = (c) => { caps = c && typeof c === 'object' ? c : null; }; // la app avisa cuando cambian los atajos permitidos
  const ask = (msg, ms) => new Promise((res) => {
    const id = ++n, t = setTimeout(() => { wait.delete(id); res({ ok: false, text: 'la app no respondió a tiempo' }); }, ms);
    wait.set(id, (r) => { clearTimeout(t); res(r); });
    try { app.postMessage({ ...msg, id }); } catch { clearTimeout(t); wait.delete(id); res({ ok: false, text: 'no se pudo hablar con la app' }); }
  });
  const refresh = () => ask({ tipo: 'capacidades' }, 2500).then((r) => { if (r?.ok && r.caps) caps = r.caps; });
  void refresh();
  return {
    /** Lo que la app permite, tal como va en el saludo de la conversación (o nada si aún no respondió o está apagado). */
    get caps() { return caps; },
    refresh,
    run: (m) => ask({ tipo: 'accion', accion: m.accion, nombre: m.nombre, direccion: m.direccion, nivel: m.nivel, cambio: m.cambio, texto: m.texto, numero: m.numero, zona: m.zona === true, op: m.op, titulo: m.titulo }, m.accion === 'atajo' ? 70_000 : m.accion === 'pantalla' ? (m.zona ? 47_000 : 23_000) : 15_000),
  };
}
