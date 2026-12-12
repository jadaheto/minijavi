// Chat escrito del modo dueño: una caja para escribirle al avatar (como en un chat) y el texto de la conversación a la
// vista. Solo dibuja y avisa: quién puede escribir lo decide el servidor. Todo el texto entra con textContent.
export function createChat(root, { onSend, onMute }) {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const log = el('ol', { className: 'chat-log', hidden: true }); log.setAttribute('aria-live', 'polite'); log.setAttribute('aria-label', 'Conversación');
  const toggle = el('button', { type: 'button', className: 'chat-toggle', textContent: 'Chat' }); toggle.setAttribute('aria-expanded', 'false');
  const voice = el('input', { type: 'checkbox', checked: true }), voiceLabel = el('label', { className: 'chat-voice' }, voice, ' Voz');
  const input = el('textarea', { rows: 1, maxLength: 2000, placeholder: 'Escríbele a Javi…', enterKeyHint: 'send' }); input.setAttribute('aria-label', 'Mensaje para el avatar');
  const sendBtn = el('button', { type: 'submit', textContent: 'Enviar' });
  const form = el('form', { className: 'chat-form' }, input, sendBtn);
  root.replaceChildren(el('div', { className: 'chat-head' }, toggle, voiceLabel), log, form);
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
  const submit = () => { const t = input.value.replace(/\s+/g, ' ').trim(); if (!t) return; input.value = ''; grow(); onSend(t); };
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } });
  input.addEventListener('input', grow);
  toggle.addEventListener('click', () => setOpen(!open));
  voice.addEventListener('change', () => onMute(!voice.checked));
  return {
    show(v) { root.hidden = !v; },
    get shown() { return !root.hidden; },
    user: (t) => add('yo', t), avatar: (t) => add('javi', t), note: (t) => add('aviso', t),
    focus: () => input.focus(),
  };
}
