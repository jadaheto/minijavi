// Chat escrito del modo dueño: una caja para escribirle al avatar (como en un chat) y el texto de la conversación a la
// vista. Solo dibuja y avisa: quién puede escribir lo decide el servidor. Todo el texto entra con textContent.
// Adjuntos: el clip (o arrastrar un archivo a la caja) lo sube al servidor; aquí solo queda su etiqueta. Al enviar, el
// mensaje lleva los identificadores. El archivo nunca se lee ni se muestra en la página.
export function createChat(root, { onSend, onMute }) {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const log = el('ol', { className: 'chat-log', hidden: true }); log.setAttribute('aria-live', 'polite'); log.setAttribute('aria-label', 'Conversación');
  const toggle = el('button', { type: 'button', className: 'chat-toggle', textContent: 'Chat' }); toggle.setAttribute('aria-expanded', 'false');
  const voice = el('input', { type: 'checkbox', checked: true }), voiceLabel = el('label', { className: 'chat-voice' }, voice, ' Voz');
  const input = el('textarea', { rows: 1, maxLength: 4000000, placeholder: 'Escríbele a Javi…', enterKeyHint: 'send' }); input.setAttribute('aria-label', 'Mensaje para el avatar');
  const sendBtn = el('button', { type: 'submit', textContent: 'Enviar' });
  const pick = el('input', { type: 'file', multiple: true, hidden: true, accept: '.md,.markdown,.txt,.js,.mjs,.cjs,.ts,.jsx,.tsx,.css,.scss,.json,.html,.htm,.csv,.tsv,.yaml,.yml,.xml,.svg,.py,.sql,.toml,.ini,text/*' });
  const clip = el('button', { type: 'button', className: 'chat-clip', title: 'Adjuntar archivos de texto' }); clip.setAttribute('aria-label', 'Adjuntar archivos'); { const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path'); for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 20, height: 20, 'aria-hidden': 'true' })) svg.setAttribute(k, v); for (const [k, v] of Object.entries({ d: 'M8 12.5l6.2-6.2a2.6 2.6 0 013.7 3.7l-7.6 7.6a4.4 4.4 0 01-6.2-6.2l7.3-7.3', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(k, v); svg.append(path); clip.append(svg); }
  const chips = el('ul', { className: 'chat-files', hidden: true }); chips.setAttribute('aria-label', 'Archivos adjuntos');
  const status = el('p', { className: 'chat-status', hidden: true }); status.setAttribute('role', 'status');
  const form = el('form', { className: 'chat-form' }, clip, pick, input, sendBtn);
  root.replaceChildren(el('div', { className: 'chat-head' }, toggle, voiceLabel), log, chips, status, form);
  let files = [], uploading = 0, statusTimer, noFiles = false;
  const say = (t, bad) => { clearTimeout(statusTimer); status.textContent = t; status.hidden = !t; status.classList.toggle('bad', !!bad); if (t && !uploading) statusTimer = setTimeout(() => say(''), bad ? 9000 : 4000); };
  const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const drawChips = () => {
    chips.replaceChildren(...files.map((f) => {
      const x = el('button', { type: 'button', textContent: '×' }); x.setAttribute('aria-label', `Quitar ${f.name}`);
      x.addEventListener('click', () => { files = files.filter((y) => y !== f); drawChips(); fetch(new URL(`owner/adjuntos/${f.id}`, location.href), { method: 'DELETE', credentials: 'same-origin' }).catch(() => undefined); });
      return el('li', {}, el('span', { textContent: `${f.name} · ${kb(f.bytes)}` }), x);
    }));
    chips.hidden = !files.length;
  };
  const upload = async (list) => {
    const out = { names: [], errors: [] }, bad = (t) => { out.errors.push(t); say(t, true); };
    for (const file of [...list].slice(0, 10)) {
      uploading++; say(`Subiendo ${file.name}…`);
      try {
        const r = await fetch(new URL(`owner/adjuntos?nombre=${encodeURIComponent(file.name)}`, location.href), { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
        const j = await r.json().catch(() => ({}));
        uploading--;
        if (r.ok && j.id) { files.push(j); out.names.push(file.name); drawChips(); say(''); }
        else bad(j.message || (r.status === 401 ? 'Este dispositivo no está registrado.' : r.status === 413 ? `${file.name} pesa demasiado.` : `No se pudo adjuntar ${file.name}.`));
      } catch { uploading--; bad(`No se pudo subir ${file.name}. Revisa la conexión.`); }
    }
    input.focus();
    return out;
  };
  clip.addEventListener('click', () => pick.click());
  pick.addEventListener('change', () => { if (pick.files?.length) void upload(pick.files); pick.value = ''; });
  root.addEventListener('dragover', (e) => { if (!noFiles && e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); root.classList.add('drop'); } });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); });
  root.addEventListener('drop', (e) => { root.classList.remove('drop'); if (!noFiles && e.dataTransfer?.files?.length) { e.preventDefault(); void upload(e.dataTransfer.files); } });
  let open = false, count = 0;
  const setOpen = (v) => { open = v; log.hidden = !open || !log.children.length; toggle.setAttribute('aria-expanded', String(open)); toggle.textContent = open || !count ? 'Chat' : `Chat (${count})`; if (open) { count = 0; log.scrollTop = log.scrollHeight; } };
  const add = (who, text) => {
    const t = String(text ?? '').trim(); if (!t) return;
    const last = log.lastElementChild; if (last && last.dataset.who === who && last.lastChild.textContent === t) return; // el mismo mensaje no entra dos veces
    const li = el('li', { className: `chat-${who}` }, el('span', { className: 'chat-who', textContent: who === 'yo' ? 'Tú' : who === 'javi' ? 'Javi' : 'Aviso' }), el('p', { textContent: t })); li.dataset.who = who;
    log.append(li); while (log.children.length > 80) log.firstElementChild.remove();
    if (!open && who !== 'yo') count++;
    // Con el primer mensaje se abre sola, salvo en pantallas angostas: ahí taparía la cara (se abre con el botón y los subtítulos siguen a la vista).
    if (!open && log.children.length === 1 && !matchMedia('(max-width: 760px)').matches) setOpen(true); else setOpen(open);
    log.scrollTop = log.scrollHeight;
  };
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 120)}px`; };
  const submit = () => {
    if (uploading) { say('Espera a que termine de subir el archivo.'); return; }
    const t = input.value.trim(); if (!t && !files.length) return;
    const ids = files.map((f) => f.id); files = []; drawChips(); input.value = ''; grow(); onSend(t, ids);
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  input.addEventListener('input', grow);
  toggle.addEventListener('click', () => setOpen(!open));
  voice.addEventListener('change', () => onMute(!voice.checked));
  return {
    show(v) { root.hidden = !v; },
    /** Chat de un visitante: sin adjuntos y con mensajes cortos. */
    plain(max = 500) { noFiles = true; clip.hidden = true; pick.disabled = true; input.maxLength = max; },
    /** Deja el cursor en la caja (acceso directo «Chat escrito» de la app instalada). */
    focus() { if (!root.hidden) input.focus(); },
    /** Un botón más en la cabecera del chat (por ejemplo «Activar avisos»). Devuelve el botón para poder quitarlo. */
    action(label, fn) { const b = el('button', { type: 'button', className: 'chat-toggle chat-action', textContent: label }); b.addEventListener('click', () => fn(b)); root.querySelector('.chat-head').append(b); return b; },
    /** Envía un texto como si Javier lo hubiera escrito (acceso directo «Resumen del día»). */
    submit(text) { if (root.hidden || !String(text ?? '').trim()) return; input.value = String(text); submit(); },
    get shown() { return !root.hidden; },
    /** Adjunta archivos como lo haría el clip (los soltaron sobre el avatar flotante). Devuelve cuáles entraron y los errores. */
    attach: (list) => upload(list),
    user: (t) => add('yo', t), avatar: (t) => add('javi', t), note: (t) => add('aviso', t),
    focus: () => input.focus(),
  };
}
