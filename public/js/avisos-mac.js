// Avisos del Mac para la app instalada, solo en un dispositivo del dueño: los avisos del avatar (interesados, taller,
// correo, alertas) llegan como notificación del sistema y suman en la insignia del icono del Dock mientras la ventana no
// está al frente. Con la app cerrada no llega nada (para eso están Telegram y WhatsApp). No usa service worker ni push.
// `bridge`: dentro de la app nativa de Mac los avisos se entregan a la app (que decide si los muestra) en vez de usar las
// notificaciones del navegador.
export function createDeskNotices({ base = location.href, onAsk, bridge } = {}) {
  const canNotify = 'Notification' in window, canBadge = 'setAppBadge' in navigator;
  let last = 0, unseen = 0, running = false, stopped = false;
  const front = () => !document.hidden && document.hasFocus();
  const badge = () => { if (!canBadge) return; (unseen ? navigator.setAppBadge(unseen) : navigator.clearAppBadge()).catch(() => undefined); };
  const clear = () => { if (unseen) { unseen = 0; badge(); } };
  window.addEventListener('focus', clear); document.addEventListener('visibilitychange', () => { if (front()) clear(); });
  const show = (n) => {
    if (bridge) { bridge({ tipo: 'aviso', id: Number(n.id) || 0, titulo: String(n.title || 'Javi').slice(0, 80), cuerpo: String(n.body || '').slice(0, 200) }); return; }
    if (front()) return; // con la ventana al frente ya se ve y se oye en la página
    unseen++; badge();
    if (!canNotify || Notification.permission !== 'granted') return;
    try { const x = new Notification(String(n.title || 'Javi').slice(0, 80), { body: String(n.body || '').slice(0, 200), tag: `aviso-${n.id}`, silent: false }); x.onclick = () => { window.focus(); x.close(); }; } catch { /* este navegador no deja crearlas desde la página */ }
  };
  const ask = async (q) => { const r = await fetch(new URL(`owner/avisos${q}`, base), { cache: 'no-store', credentials: 'same-origin' }); if (r.status === 401) { stopped = true; bridge?.({ tipo: 'sin_dueno' }); throw new Error('sin permiso'); } if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function loop() {
    if (running) return; running = true;
    try { last = Number((await ask('')).last) || 0; } catch { /* se reintenta abajo */ }
    while (!stopped) {
      try { const d = await ask(`?desde=${last}&espera=25`); for (const n of d.notices ?? []) { last = Math.max(last, Number(n.id) || 0); show(n); } if (d.quiet) await sleep(5 * 60_000); }
      catch { if (!stopped) await sleep(30_000); }
    }
    running = false;
  }
  return {
    start: () => void loop(),
    /** Se puede pedir el permiso (hay notificaciones y nadie ha respondido todavía). */
    get askable() { return canNotify && Notification.permission === 'default'; },
    get supported() { return !!bridge || canNotify || canBadge; },
    /** Pide el permiso. Debe llamarse desde un clic. Devuelve 'granted' | 'denied' | 'default'. */
    async request() { if (!canNotify) return 'denied'; const p = await Notification.requestPermission(); onAsk?.(p); return p; },
    get unseen() { return unseen; },
  };
}
